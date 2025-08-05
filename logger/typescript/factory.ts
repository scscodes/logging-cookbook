// ===================================================================
// LOGGER FACTORY & CORE HANDLERS
// ===================================================================
// Purpose: Core logging implementation with handlers and formatters
// Dependencies: fs, path
//
// Key Components:
// - LogLevel: Enum and mapping utilities
// - LogContext: Stack trace parsing and metadata injection
// - LogHandler: Abstract base class for output handlers
// - ConsoleHandler: Console output with stderr/stdout routing
// - FileHandler: File output with rotation support
// - Logger: Main logging class with async support
// - LoggerFactory: Singleton factory pattern
//
// Handler Features:
// - Per-handler level overrides (inherit from global or specify)
// - File rotation (size-based and time-based)
// - Promise/async method support
// - Cross-platform timezone handling
// - Structured format: [LEVEL][TIME TZ][function][line]
//
// Usage:
//   import { log, Logger, LoggerFactory } from './logger';
//   log.info('Message');  // Global logger instance
//   const logger = LoggerFactory.getLogger('custom');  // Named logger
// ===================================================================

import * as fs from 'fs';
import * as path from 'path';
import * as glob from 'glob';
import { getConfig, reloadConfig, LoggerConfig } from './config';

enum LogLevel {
    TRACE = 0,
    DEBUG = 1,
    INFO = 2,
    WARN = 3,
    ERROR = 4,
    FATAL = 5
}

const LOG_LEVEL_MAP: Record<string, LogLevel> = {
    'TRACE': LogLevel.TRACE,
    'DEBUG': LogLevel.DEBUG,
    'INFO': LogLevel.INFO,
    'WARN': LogLevel.WARN,
    'ERROR': LogLevel.ERROR,
    'FATAL': LogLevel.FATAL
};

const LEVEL_NAMES: Record<LogLevel, string> = {
    [LogLevel.TRACE]: 'TRACE',
    [LogLevel.DEBUG]: 'DEBUG',
    [LogLevel.INFO]: 'INFO',
    [LogLevel.WARN]: 'WARN',
    [LogLevel.ERROR]: 'ERROR',
    [LogLevel.FATAL]: 'FATAL'
};

interface CallerInfo {
    file: string;
    line: number;
    function: string;
}

interface LogEntry {
    timestamp: string;
    level: string;
    message: string;
    caller?: CallerInfo;
    [key: string]: any;
}

class LogContext {
    private config: LoggerConfig;

    constructor(config: LoggerConfig) {
        this.config = config;
    }

    getCallerInfo(skipFrames: number = 2): CallerInfo {
        try {
            const stack = new Error().stack;
            if (!stack) return { file: 'unknown', line: 0, function: 'unknown' };

            const lines = stack.split('\n');
            const targetLine = lines[skipFrames + 1]; // +1 to account for Error() line
            
            if (targetLine) {
                // Parse stack trace line (Node.js format)
                const match = targetLine.match(/at\s+(.+?)\s+\((.+):(\d+):\d+\)/) ||
                             targetLine.match(/at\s+(.+):(\d+):\d+/);
                
                if (match) {
                    const func = match[1] || 'anonymous';
                    const file = path.basename(match[2] || 'unknown');
                    const line = parseInt(match[3] || '0', 10);
                    
                    return { file, line, function: func };
                }
            }
        } catch (error) {
            // Silently handle errors
        }

        return { file: 'unknown', line: 0, function: 'unknown' };
    }

    buildLogEntry(level: string, message: string, data: Record<string, any> = {}): LogEntry {
        const entry: LogEntry = {
            level,
            message,
            ...this.config.context.custom_fields,
            ...data
        };

        // Add timestamp based on config
        const timestampFormat = this.config.output.formats.structured.timestamp || 'short';
        const timezoneSettings = this.config.output.formats.structured.timezone || 'UTC';
        
        if (timestampFormat !== 'none') {
            entry.timestamp = this.formatTimestamp(timestampFormat, timezoneSettings);
        }

        // Add caller info if configured
        if (this.config.context.auto_inject.includes('caller_info')) {
            entry.caller = this.getCallerInfo();
        }

        return entry;
    }

    private formatTimestamp(formatType: string, timezoneSetting: string): string {
        try {
            const now = new Date();
            let tzAbbrev = 'UTC';
            
            if (timezoneSetting === 'local') {
                tzAbbrev = Intl.DateTimeFormat().resolvedOptions().timeZone || 'LOCAL';
                // Simplify timezone display
                tzAbbrev = tzAbbrev.split('/').pop() || 'LOCAL';
            } else if (timezoneSetting !== 'UTC') {
                tzAbbrev = timezoneSetting;
            }
            
            if (formatType === 'iso8601') {
                return `${now.toISOString()} ${tzAbbrev}`;
            } else if (formatType === 'short') {
                return `${now.toTimeString().split(' ')[0]} ${tzAbbrev}`;
            } else {
                return `${now.toISOString()} ${tzAbbrev}`;
            }
        } catch (error) {
            // Fallback to simple format
            return `${new Date().toTimeString().split(' ')[0]} UTC`;
        }
    }
}

abstract class LogHandler {
    protected config: any;
    protected enabled: boolean;

    constructor(config: any) {
        this.config = config;
        this.enabled = config.enabled ?? true;
    }

    abstract handle(entry: LogEntry): void;

    protected shouldHandle(level: string): boolean {
        if (!this.enabled) return false;
        
        const levelValue = LOG_LEVEL_MAP[level] ?? LogLevel.INFO;
        const handlerLevel = this.config.level === 'inherit' 
            ? LogLevel.INFO  // Will be overridden by global level check
            : LOG_LEVEL_MAP[this.config.level] ?? LogLevel.INFO;
        
        return levelValue >= handlerLevel;
    }

    protected formatEntry(entry: LogEntry): string {
        // New format: [LEVEL][TIME TIMEZONE][location...][###]
        const { level, timestamp, message, caller } = entry;
        
        // Build parts
        const levelPart = `[${level}]`;
        const timePart = timestamp ? `[${timestamp}]` : '';
        
        // Build location part (function/class info)
        let locationPart = '';
        if (caller) {
            const funcName = caller.function || 'unknown';
            locationPart = `[${funcName}]`;
        }
        
        // Build line part
        let linePart = '';
        if (caller && caller.line) {
            linePart = `[${caller.line}]`;
        }
        
        return `${levelPart}${timePart}${locationPart}${linePart} ${message}`;
    }
}

class ConsoleHandler extends LogHandler {
    handle(entry: LogEntry): void {
        if (!this.shouldHandle(entry.level)) return;

        try {
            const formatted = this.formatEntry(entry);
            
            if (['ERROR', 'FATAL'].includes(entry.level)) {
                process.stderr.write(formatted + '\n');
            } else {
                process.stdout.write(formatted + '\n');
            }
        } catch (error) {
            // Fallback - never let handler errors break the application
            try {
                process.stderr.write(`Logger error: ${entry.message}\n`);
            } catch {
                // Silent failure
            }
        }
    }
}

class FileHandler extends LogHandler {
    private path: string;
    private rotationConfig: any;
    private rotationEnabled: boolean;
    private maxSizeMb: number;
    private maxFiles: number;
    private rotationTime: string;
    private lastRotationCheck: Date;

    constructor(config: any) {
        super(config);
        this.path = config.path || './app.log';
        this.rotationConfig = config.rotation || {};
        this.rotationEnabled = this.rotationConfig.enabled || false;
        this.maxSizeMb = this.rotationConfig.max_size_mb || 10;
        this.maxFiles = this.rotationConfig.max_files || 5;
        this.rotationTime = this.rotationConfig.rotation_time || 'daily';
        
        // Ensure directory exists
        this.ensureDirectory();
        
        // Track last rotation check
        this.lastRotationCheck = new Date();
    }

    private ensureDirectory(): void {
        try {
            const logDir = path.dirname(this.path);
            if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir, { recursive: true });
            }
        } catch (error) {
            // Fall back to current directory if can't create log dir
            this.path = './app.log';
        }
    }

    handle(entry: LogEntry): void {
        if (!this.enabled) return;

        try {
            // Check if rotation is needed
            if (this.rotationEnabled) {
                this.checkRotation();
            }

            const formatted = this.formatEntry(entry);
            fs.appendFileSync(this.path, formatted + '\n', 'utf8');
        } catch (error) {
            // Fallback to console on file errors
            try {
                process.stderr.write(`File logging failed: ${entry.message}\n`);
            } catch {
                // Silent failure
            }
        }
    }

    private checkRotation(): void {
        try {
            // Size-based rotation
            if (fs.existsSync(this.path)) {
                const stats = fs.statSync(this.path);
                const fileSizeMb = stats.size / (1024 * 1024);
                if (fileSizeMb >= this.maxSizeMb) {
                    this.rotateBySize();
                    return;
                }
            }

            // Time-based rotation
            if (this.shouldRotateByTime()) {
                this.rotateByTime();
            }
        } catch (error) {
            // Don't let rotation errors break logging
        }
    }

    private shouldRotateByTime(): boolean {
        const now = new Date();

        switch (this.rotationTime) {
            case 'hourly':
                return now.getHours() !== this.lastRotationCheck.getHours() ||
                       now.getDate() !== this.lastRotationCheck.getDate();
            case 'daily':
                return now.getDate() !== this.lastRotationCheck.getDate() ||
                       now.getMonth() !== this.lastRotationCheck.getMonth();
            case 'weekly':
                const nowWeek = this.getWeekNumber(now);
                const lastWeek = this.getWeekNumber(this.lastRotationCheck);
                return nowWeek !== lastWeek;
            case 'monthly':
                return now.getMonth() !== this.lastRotationCheck.getMonth() ||
                       now.getFullYear() !== this.lastRotationCheck.getFullYear();
            default:
                return false;
        }
    }

    private getWeekNumber(date: Date): number {
        const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
        const dayNum = d.getUTCDay() || 7;
        d.setUTCDate(d.getUTCDate() + 4 - dayNum);
        const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
    }

    private rotateBySize(): void {
        if (!fs.existsSync(this.path)) return;

        try {
            // Generate timestamp for rotated file
            const timestamp = new Date().toISOString()
                .replace(/[:.]/g, '')
                .replace('T', '_')
                .slice(0, 15);
            
            const parsedPath = path.parse(this.path);
            const rotatedPath = path.join(
                parsedPath.dir,
                `${parsedPath.name}_${timestamp}${parsedPath.ext}`
            );

            // Move current file to rotated name
            fs.renameSync(this.path, rotatedPath);

            // Clean up old files
            this.cleanupOldFiles();
        } catch (error) {
            // Silent failure
        }
    }

    private rotateByTime(): void {
        if (!fs.existsSync(this.path)) return;

        try {
            // Generate timestamp for rotated file
            let timestamp: string;
            const lastCheck = this.lastRotationCheck;

            switch (this.rotationTime) {
                case 'hourly':
                    timestamp = lastCheck.toISOString().slice(0, 13).replace(/[:-]/g, '');
                    break;
                case 'daily':
                    timestamp = lastCheck.toISOString().slice(0, 10).replace(/-/g, '');
                    break;
                case 'weekly':
                    const year = lastCheck.getFullYear();
                    const week = this.getWeekNumber(lastCheck);
                    timestamp = `${year}_W${week.toString().padStart(2, '0')}`;
                    break;
                case 'monthly':
                    timestamp = lastCheck.toISOString().slice(0, 7).replace('-', '');
                    break;
                default:
                    timestamp = lastCheck.toISOString().slice(0, 19).replace(/[:-]/g, '').replace('T', '_');
            }

            const parsedPath = path.parse(this.path);
            const rotatedPath = path.join(
                parsedPath.dir,
                `${parsedPath.name}_${timestamp}${parsedPath.ext}`
            );

            // Only rotate if file has content
            const stats = fs.statSync(this.path);
            if (stats.size > 0) {
                fs.renameSync(this.path, rotatedPath);
            }

            // Update last rotation check
            this.lastRotationCheck = new Date();

            // Clean up old files
            this.cleanupOldFiles();
        } catch (error) {
            // Silent failure
        }
    }

    private cleanupOldFiles(): void {
        try {
            const parsedPath = path.parse(this.path);
            const pattern = path.join(parsedPath.dir, `${parsedPath.name}_*${parsedPath.ext}`);
            
            // Note: In a real implementation, you might want to use a more robust glob library
            // For now, we'll use a simple approach
            const logFiles: string[] = [];
            try {
                const files = fs.readdirSync(parsedPath.dir);
                for (const file of files) {
                    if (file.startsWith(parsedPath.name + '_') && file.endsWith(parsedPath.ext)) {
                        logFiles.push(path.join(parsedPath.dir, file));
                    }
                }
            } catch (error) {
                return; // Can't read directory
            }

            // Sort by modification time (oldest first)
            logFiles.sort((a, b) => {
                try {
                    const statA = fs.statSync(a);
                    const statB = fs.statSync(b);
                    return statA.mtime.getTime() - statB.mtime.getTime();
                } catch {
                    return 0;
                }
            });

            // Remove excess files
            const filesToRemove = logFiles.length - this.maxFiles + 1; // +1 for current log
            if (filesToRemove > 0) {
                for (let i = 0; i < filesToRemove; i++) {
                    try {
                        fs.unlinkSync(logFiles[i]);
                    } catch (error) {
                        // Silent failure for individual file removal
                    }
                }
            }
        } catch (error) {
            // Silent failure
        }
    }
}

class SilenceContext {
    private logger: Logger;
    private originalSilent: boolean;

    constructor(logger: Logger) {
        this.logger = logger;
        this.originalSilent = logger['_silent'];
    }

    enter(): this {
        this.logger['_silent'] = true;
        return this;
    }

    exit(): void {
        this.logger['_silent'] = this.originalSilent;
    }
}

export class Logger {
    private config: LoggerConfig;
    private context: LogContext;
    private handlers: LogHandler[];
    private minLevel: LogLevel;
    private _silent: boolean;

    constructor(config: LoggerConfig) {
        this.config = config;
        this.context = new LogContext(config);
        this.handlers = this.setupHandlers();
        this.minLevel = LOG_LEVEL_MAP[config.levels.default] ?? LogLevel.INFO;
        this._silent = config._runtime_silent ?? false;
        
        // Log the config state on initialization
        this.logConfigState();
    }

    private logConfigState(): void {
        try {
            const meta = (this.config as any)._meta || {};
            
            // Build config summary
            const summary = {
                config_source: meta.config_path || 'unknown',
                environment: meta.environment || 'unknown',
                level: this.config.levels.default,
                silent_mode: this._silent,
                handlers: this.config.output.handlers.map(h => h.type || 'unknown'),
                auto_instrument_patterns: this.config.auto_instrument.patterns
            };
            
            // Create multi-line formatted output for better readability
            const lines = [
                'Logger Configuration:',
                `  Source: ${summary.config_source}`,
                `  Environment: ${summary.environment}`,
                `  Level: ${summary.level}`,
                `  Silent: ${summary.silent_mode}`,
                `  Handlers: ${summary.handlers.join(', ')}`,
                `  Auto-instrument: ${summary.auto_instrument_patterns.join(', ')}`
            ];
            
            // Add warnings section
            const warnings = meta.warnings || [];
            if (warnings.length > 0) {
                lines.push('  Warnings:');
                warnings.forEach((warning: string) => {
                    lines.push(`    - ${warning}`);
                });
            }
            
            // Add error section
            if (meta.error) {
                lines.push('  Config Error:');
                lines.push(`    ${meta.error}`);
            }
            
            // Force this to always log (bypass silence and level checks)
            lines.forEach(line => {
                const entry = this.context.buildLogEntry('INFO', line);
                this.handlers.forEach(handler => handler.handle(entry));
            });
            
        } catch (error) {
            // Never let config logging break initialization
        }
    }

    private setupHandlers(): LogHandler[] {
        const handlers: LogHandler[] = [];

        for (const handlerConfig of this.config.output.handlers) {
            const handlerType = handlerConfig.type || 'console';

            if (handlerType === 'console') {
                handlers.push(new ConsoleHandler(handlerConfig, this.minLevel));
            } else if (handlerType === 'file') {
                handlers.push(new FileHandler(handlerConfig, this.minLevel));
            }
        }

        // Ensure at least one handler exists
        if (handlers.length === 0) {
            const defaultConfig = { enabled: true, format: 'structured', level: 'inherit' };
            handlers.push(new ConsoleHandler(defaultConfig, this.minLevel));
        }

        return handlers;
    }

    private shouldLog(level: string): boolean {
        if (this._silent) return false;
        
        const levelValue = LOG_LEVEL_MAP[level] ?? LogLevel.INFO;
        return levelValue >= this.minLevel;
    }

    private _log(level: string, message: string, data: Record<string, any> = {}): void {
        if (!this.shouldLog(level)) return;

        try {
            const entry = this.context.buildLogEntry(level, message, data);
            
            for (const handler of this.handlers) {
                handler.handle(entry);
            }
        } catch (error) {
            // Logger should never break the application
            try {
                process.stderr.write(`Logger internal error: ${message}\n`);
            } catch {
                // Silent failure
            }
        }
    }

    trace(message: string, data?: Record<string, any>): void {
        this._log('TRACE', message, data);
    }

    debug(message: string, data?: Record<string, any>): void {
        this._log('DEBUG', message, data);
    }

    info(message: string, data?: Record<string, any>): void {
        this._log('INFO', message, data);
    }

    warn(message: string, data?: Record<string, any>): void {
        this._log('WARN', message, data);
    }

    error(message: string, data?: Record<string, any>): void {
        this._log('ERROR', message, data);
    }

    fatal(message: string, data?: Record<string, any>): void {
        this._log('FATAL', message, data);
    }

    setSilent(silent: boolean): void {
        this._silent = silent;
    }

    setLevel(level: string): void {
        this.minLevel = LOG_LEVEL_MAP[level.toUpperCase()] ?? LogLevel.INFO;
    }

    silence(): SilenceContext {
        return new SilenceContext(this);
    }
}

export class LoggerFactory {
    private static instances: Map<string, Logger> = new Map();
    private static config: LoggerConfig | null = null;

    static getLogger(name?: string): Logger {
        if (!this.config) {
            this.config = getConfig();
        }

        const instanceName = name || this.config.logger.name;

        if (!this.instances.has(instanceName)) {
            this.instances.set(instanceName, new Logger(this.config));
        }

        return this.instances.get(instanceName)!;
    }

    static reloadConfig(): void {
        this.config = reloadConfig();

        // Update existing instances
        for (const instance of this.instances.values()) {
            (instance as any).config = this.config;
            (instance as any).handlers = (instance as any).setupHandlers();
            (instance as any).minLevel = LOG_LEVEL_MAP[this.config.levels.default] ?? LogLevel.INFO;
            (instance as any)._silent = this.config._runtime_silent ?? (instance as any)._silent;
        }
    }
}

// Global logger instance
export const log = LoggerFactory.getLogger();

// Decorator functions
export function track(target: any, propertyKey: string, descriptor: PropertyDescriptor): void {
    const originalMethod = descriptor.value;

    descriptor.value = function(...args: any[]) {
        const funcName = `${target.constructor.name}.${propertyKey}`;
        log.debug(`Entering ${funcName}`);

        try {
            const result = originalMethod.apply(this, args);
            
            // Handle async methods
            if (result && typeof result.then === 'function') {
                return result
                    .then((res: any) => {
                        log.debug(`Exiting ${funcName}`);
                        return res;
                    })
                    .catch((error: any) => {
                        log.error(`Exception in ${funcName}`, { error: error.message });
                        throw error;
                    });
            }

            log.debug(`Exiting ${funcName}`);
            return result;
        } catch (error: any) {
            log.error(`Exception in ${funcName}`, { error: error.message });
            throw error;
        }
    };
}

export function audit(options: { includeArgs?: boolean; level?: string } = {}) {
    return function(target: any, propertyKey: string, descriptor: PropertyDescriptor): void {
        const originalMethod = descriptor.value;
        const { includeArgs = false, level = 'INFO' } = options;

        descriptor.value = function(...args: any[]) {
            const funcName = `${target.constructor.name}.${propertyKey}`;
            
            const logData: Record<string, any> = { function: funcName };
            if (includeArgs) {
                logData.args = args;
            }

            (log as any)[level.toLowerCase()](`Audit: ${funcName} called`, logData);

            return originalMethod.apply(this, args);
        };
    };
}
