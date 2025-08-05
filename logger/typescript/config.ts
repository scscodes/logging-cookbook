// ===================================================================
// LOGGER CONFIG LOADER
// ===================================================================
// Purpose: Loads and manages logger configuration from YAML files
// Dependencies: fs, path, js-yaml
// 
// Key Features:
// - Searches for .log-config.yaml in multiple locations
// - Environment-specific config support (dev/test/prod)
// - CLI and environment variable overrides (--silent, --log-level)
// - Graceful fallback to defaults on errors
// - TypeScript interfaces for type safety
//
// Usage:
//   import { getConfig, reloadConfig, LoggerConfig } from './logger/config';
//   const config = getConfig();  // Load config once
//   const config = reloadConfig();  // Force reload
//
// Config Search Order:
//   1. .log-config.{env}.yaml
//   2. .log-config.yaml
//   3. config/log-config.{env}.yaml
//   4. config/log-config.yaml
//   5. .config/log-config.{env}.yaml
//   6. .config/log-config.yaml
//   7. Built-in defaults
// ===================================================================

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'js-yaml';

interface LoggerConfig {
    logger: {
        name: string;
        version: string;
    };
    levels: {
        default: string;
        runtime_override: boolean;
        hierarchy: string[];
    };
    output: {
        handlers: Array<{
            type: string;
            enabled: boolean;
            format: string;
            path?: string;
            rotation?: string;
        }>;
        formats: {
            structured: {
                timestamp: string;
                include_caller: boolean;
                include_stack: boolean;
            };
        };
    };
    context: {
        auto_inject: string[];
        custom_fields: Record<string, any>;
    };
    behavior: {
        silent_mode: {
            env_var: string;
            cli_flag: string;
        };
        error_handling: {
            fail_silently: boolean;
            fallback_to_console: boolean;
        };
        performance: {
            async_mode: boolean;
            buffer_size: number;
            lazy_evaluation: boolean;
        };
    };
    auto_instrument: {
        patterns: string[];
        regex_patterns: string[];
        method_patterns: string[];
    };
    silence_control: {
        class_attribute: string;
        init_parameter: string;
        cli_override: string;
        env_override: string;
    };
    _runtime_silent?: boolean;
}

export class ConfigLoader {
    private static readonly DEFAULT_CONFIG: LoggerConfig = {
        logger: {
            name: 'app-logger',
            version: '1.0'
        },
        levels: {
            default: 'INFO',
            runtime_override: true,
            hierarchy: ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'FATAL']
        },
        output: {
            handlers: [
                { type: 'console', enabled: true, format: 'structured' },
                {
                    type: 'file',
                    enabled: false,
                    format: 'structured',
                    path: './logs/app.log',
                    level: 'inherit',  // "inherit" uses global level, or specify: "DEBUG", "INFO", etc.
                    rotation: {
                        enabled: false,
                        max_size_mb: 10,
                        max_files: 5,
                        rotation_time: 'daily'  // "hourly", "daily", "weekly", or "monthly"
                    }
                }
            ],
            formats: {
                structured: {
                    timestamp: 'short',     // "iso8601", "short", or "none"
                    timezone: 'local',      // "UTC", "local", or timezone name
                    include_caller: true,
                    include_stack: false
                }
            }
        },
        context: {
            auto_inject: ['timestamp', 'level', 'caller_info'],
            custom_fields: {}
        },
        behavior: {
            silent_mode: {
                env_var: 'LOG_SILENT',
                cli_flag: '--silent'
            },
            error_handling: {
                fail_silently: true,
                fallback_to_console: true
            },
            performance: {
                async_mode: false,
                buffer_size: 1000,
                lazy_evaluation: true
            }
        },
        auto_instrument: {
            patterns: ['Base*', '*Handler', '*Service', 'LoggedClass'],
            regex_patterns: ['^(Base|Abstract).*', '.*Controller$'],
            method_patterns: ['.*']
        },
        silence_control: {
            class_attribute: '_silent',
            init_parameter: 'silent',
            cli_override: '--silent',
            env_override: 'LOG_SILENT'
        }
    };

    private config: LoggerConfig | null = null;
    private configPath: string | null = null;

    public load(): LoggerConfig {
        try {
            // Find config file
            const configPath = this.findConfigFile();
            let fileConfig: Partial<LoggerConfig> = {};
            
            if (configPath) {
                this.configPath = configPath;
                const fileContent = fs.readFileSync(configPath, 'utf8');
                fileConfig = yaml.load(fileContent) as Partial<LoggerConfig> || {};
            } else {
                this.warnings.push('No config file found, using defaults');
            }

            // Merge with defaults
            this.config = this.deepMerge(
                JSON.parse(JSON.stringify(ConfigLoader.DEFAULT_CONFIG)), 
                fileConfig
            ) as LoggerConfig;

            // Apply environment overrides
            this.applyEnvironmentOverrides();

            // Apply CLI overrides
            this.applyCliOverrides();

            // Add metadata about the config load
            (this.config as any)._meta = {
                config_path: this.configPath || 'defaults',
                environment: this.detectEnvironment(),
                warnings: [...this.warnings],
                loaded_at: new Date().toISOString()
            };

            return this.config;

        } catch (error) {
            this.handleConfigError(error as Error);
            const fallbackConfig = JSON.parse(JSON.stringify(ConfigLoader.DEFAULT_CONFIG)) as LoggerConfig;
            (fallbackConfig as any)._meta = {
                config_path: 'defaults_due_to_error',
                environment: this.detectEnvironment(),
                warnings: [...this.warnings, `Config load failed: ${(error as Error).message}`],
                loaded_at: new Date().toISOString(),
                error: (error as Error).message
            };
            return fallbackConfig;
        }
    }

    private findConfigFile(): string | null {
        // Detect environment
        const env = this.detectEnvironment();

        // Config file patterns to try
        const patterns = [
            `.log-config.${env}.yaml`,
            '.log-config.yaml',
            `config/log-config.${env}.yaml`,
            'config/log-config.yaml',
            `.config/log-config.${env}.yaml`,
            '.config/log-config.yaml'
        ];

        const basePath = process.cwd();
        for (const pattern of patterns) {
            const configPath = path.join(basePath, pattern);
            if (fs.existsSync(configPath)) {
                return configPath;
            }
        }

        return null;
    }

    private detectEnvironment(): string {
        const envVar = (process.env.NODE_ENV || process.env.ENVIRONMENT || process.env.ENV || 'development').toLowerCase();

        // Normalize environment names
        if (['dev', 'development'].includes(envVar)) {
            return 'dev';
        } else if (['test', 'testing'].includes(envVar)) {
            return 'test';
        } else if (['prod', 'production'].includes(envVar)) {
            return 'prod';
        } else {
            return envVar;
        }
    }

    private deepMerge(base: any, override: any): any {
        for (const key in override) {
            if (key in base && typeof base[key] === 'object' && typeof override[key] === 'object' && 
                !Array.isArray(base[key]) && !Array.isArray(override[key])) {
                base[key] = this.deepMerge(base[key], override[key]);
            } else {
                base[key] = override[key];
            }
        }
        return base;
    }

    private applyEnvironmentOverrides(): void {
        if (!this.config) return;

        // Silent mode
        const envSilent = process.env[this.config.behavior.silent_mode.env_var];
        if (envSilent) {
            this.config._runtime_silent = true;
            this.warnings.push(`Silent mode enabled via ${this.config.behavior.silent_mode.env_var}`);
        }

        // Log level
        const envLevel = process.env.LOG_LEVEL;
        if (envLevel) {
            const level = envLevel.toUpperCase();
            if (this.config.levels.hierarchy.includes(level)) {
                const originalLevel = this.config.levels.default;
                this.config.levels.default = level;
                this.warnings.push(`Log level overridden: ${originalLevel} -> ${level} (via LOG_LEVEL)`);
            } else {
                this.warnings.push(`Invalid LOG_LEVEL '${envLevel}', using default`);
            }
        }
    }

    private applyCliOverrides(): void {
        if (!this.config) return;

        const args = process.argv;

        // Silent flag
        const silentFlag = this.config.behavior.silent_mode.cli_flag;
        if (args.includes(silentFlag)) {
            this.config._runtime_silent = true;
            this.warnings.push(`Silent mode enabled via CLI flag ${silentFlag}`);
        }

        // Log level flag
        for (let i = 0; i < args.length; i++) {
            const arg = args[i];
            if (arg.startsWith('--log-level=')) {
                const level = arg.split('=')[1].toUpperCase();
                if (this.config.levels.hierarchy.includes(level)) {
                    const originalLevel = this.config.levels.default;
                    this.config.levels.default = level;
                    this.warnings.push(`Log level overridden: ${originalLevel} -> ${level} (via CLI)`);
                } else {
                    this.warnings.push(`Invalid CLI log level '${level}', using default`);
                }
            } else if (arg === '--log-level' && i + 1 < args.length) {
                const level = args[i + 1].toUpperCase();
                if (this.config.levels.hierarchy.includes(level)) {
                    const originalLevel = this.config.levels.default;
                    this.config.levels.default = level;
                    this.warnings.push(`Log level overridden: ${originalLevel} -> ${level} (via CLI)`);
                } else {
                    this.warnings.push(`Invalid CLI log level '${level}', using default`);
                }
            }
        }
    }

    private handleConfigError(error: Error): void {
        const errorMsg = `Logger config error: ${error.message}. Using defaults.`;
        this.warnings.push(errorMsg);
        
        // Try to write to stderr as fallback
        try {
            process.stderr.write(`${errorMsg}\n`);
        } catch {
            // If even stderr fails, continue silently
        }
    }
}

// Global config loader instance
const configLoader = new ConfigLoader();

export function getConfig(): LoggerConfig {
    return configLoader.config || configLoader.load();
}

export function reloadConfig(): LoggerConfig {
    return configLoader.load();
}

export type { LoggerConfig };
