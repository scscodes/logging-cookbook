# ===================================================================
# LOGGER CONFIG LOADER
# ===================================================================
# Purpose: Loads and manages logger configuration from YAML files
# Dependencies: yaml, os, sys, pathlib
# 
# Key Features:
# - Searches for .log-config.yaml in multiple locations
# - Environment-specific config support (dev/test/prod)
# - CLI and environment variable overrides
# - Graceful fallback to defaults on errors
# - Config validation and warning tracking
#
# Usage:
#   from logger.config import get_config, reload_config
#   config = get_config()  # Load config once
#   config = reload_config()  # Force reload
#
# Config Search Order:
#   1. .log-config.{env}.yaml
#   2. .log-config.yaml
#   3. config/log-config.{env}.yaml
#   4. config/log-config.yaml
#   5. .config/log-config.{env}.yaml
#   6. .config/log-config.yaml
#   7. Built-in defaults
# ===================================================================

import os
import sys
import yaml
from pathlib import Path
from typing import Dict, Any, Optional, List
from datetime import datetime


class ConfigLoader:
    """Handles loading and merging of logger configuration files."""
    
    def __init__(self):
        self.config = None
        self.config_path = None
        self.warnings = []  # Track config warnings/fallbacks
        self.warnings = []  # Track config warnings/fallbacks
    
    DEFAULT_CONFIG = {
        "logger": {
            "name": "app-logger",
            "version": "1.0"
        },
        "levels": {
            "default": "INFO",
            "runtime_override": True,
            "hierarchy": ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"]
        },
        "output": {
            "handlers": [
                {"type": "console", "enabled": True, "format": "structured"},
                {
                    "type": "file", 
                    "enabled": False, 
                    "format": "structured",
                    "path": "./logs/app.log",
                    "level": "inherit",  # "inherit" uses global level, or specify: "DEBUG", "INFO", etc.
                    "rotation": {
                        "enabled": False,
                        "max_size_mb": 10,
                        "max_files": 5,
                        "rotation_time": "daily"  # "hourly", "daily", "weekly", or "monthly"
                    }
                }
            ],
            "formats": {
                "structured": {
                    "timestamp": "short",  # "iso8601", "short", or "none"
                    "timezone": "local",   # "UTC", "local", or timezone name like "America/New_York"
                    "include_caller": True,
                    "include_stack": False
                }
            }
        },
        "context": {
            "auto_inject": ["timestamp", "level", "caller_info"],
            "custom_fields": {}
        },
        "behavior": {
            "silent_mode": {
                "env_var": "LOG_SILENT",
                "cli_flag": "--silent"
            },
            "error_handling": {
                "fail_silently": True,
                "fallback_to_console": True
            },
            "performance": {
                "async_mode": False,
                "buffer_size": 1000,
                "lazy_evaluation": True
            }
        },
        "auto_instrument": {
            "patterns": ["Base*", "*Handler", "*Service", "LoggedClass"],
            "regex_patterns": ["^(Base|Abstract).*", ".*Controller$"],
            "method_patterns": [".*"]
        },
        "silence_control": {
            "class_attribute": "_silent",
            "init_parameter": "silent",
            "cli_override": "--silent",
            "env_override": "LOG_SILENT"
        }
    }
    
    def __init__(self):
        self.config = None
        self.config_path = None
        
    def load(self) -> Dict[str, Any]:
        """Load configuration with fallback chain and environment overrides."""
        self.warnings = []  # Reset warnings
        
        try:
            # Find config file
            config_path = self._find_config_file()
            if config_path:
                self.config_path = config_path
                with open(config_path, 'r') as f:
                    file_config = yaml.safe_load(f) or {}
            else:
                file_config = {}
                self.warnings.append("No config file found, using defaults")
                
            # Merge with defaults
            self.config = self._deep_merge(self.DEFAULT_CONFIG.copy(), file_config)
            
            # Apply environment overrides
            self._apply_environment_overrides()
            
            # Apply CLI overrides
            self._apply_cli_overrides()
            
            # Add metadata about the config load
            self.config['_meta'] = {
                'config_path': str(self.config_path) if self.config_path else 'defaults',
                'environment': self._detect_environment(),
                'warnings': self.warnings.copy(),
                'loaded_at': datetime.utcnow().isoformat() + 'Z'
            }
            
            return self.config
            
        except Exception as e:
            self._handle_config_error(e)
            # Add error info to meta
            fallback_config = self.DEFAULT_CONFIG.copy()
            fallback_config['_meta'] = {
                'config_path': 'defaults_due_to_error',
                'environment': self._detect_environment(),
                'warnings': self.warnings + [f"Config load failed: {str(e)}"],
                'loaded_at': datetime.utcnow().isoformat() + 'Z',
                'error': str(e)
            }
            return fallback_config
    
    def _find_config_file(self) -> Optional[Path]:
        """Find config file using fallback locations and environment detection."""
        # Detect environment
        env = self._detect_environment()
        
        # Config file patterns to try
        patterns = [
            f".log-config.{env}.yaml",
            ".log-config.yaml",
            f"config/log-config.{env}.yaml",
            "config/log-config.yaml",
            f".config/log-config.{env}.yaml",
            ".config/log-config.yaml"
        ]
        
        base_path = Path.cwd()
        for pattern in patterns:
            config_path = base_path / pattern
            if config_path.exists():
                return config_path
                
        return None
    
    def _detect_environment(self) -> str:
        """Detect current environment from environment variables."""
        env_var = os.getenv('NODE_ENV') or os.getenv('ENVIRONMENT') or os.getenv('ENV', 'development')
        env_var = env_var.lower()
        
        # Normalize environment names
        if env_var in ['dev', 'development']:
            return 'dev'
        elif env_var in ['test', 'testing']:
            return 'test'
        elif env_var in ['prod', 'production']:
            return 'prod'
        else:
            return env_var
    
    def _deep_merge(self, base: Dict[str, Any], override: Dict[str, Any]) -> Dict[str, Any]:
        """Deep merge two dictionaries."""
        for key, value in override.items():
            if key in base and isinstance(base[key], dict) and isinstance(value, dict):
                base[key] = self._deep_merge(base[key], value)
            else:
                base[key] = value
        return base
    
    def _apply_environment_overrides(self):
        """Apply environment variable overrides."""
        # Silent mode
        env_silent = os.getenv(self.config['behavior']['silent_mode']['env_var'])
        if env_silent:
            self.config['_runtime_silent'] = True
            self.warnings.append(f"Silent mode enabled via {self.config['behavior']['silent_mode']['env_var']}")
            
        # Log level
        env_level = os.getenv('LOG_LEVEL')
        if env_level:
            level = env_level.upper()
            if level in self.config['levels']['hierarchy']:
                original_level = self.config['levels']['default']
                self.config['levels']['default'] = level
                self.warnings.append(f"Log level overridden: {original_level} -> {level} (via LOG_LEVEL)")
            else:
                self.warnings.append(f"Invalid LOG_LEVEL '{env_level}', using default")
    
    def _apply_cli_overrides(self):
        """Apply command line argument overrides."""
        args = sys.argv
        
        # Silent flag
        silent_flag = self.config['behavior']['silent_mode']['cli_flag']
        if silent_flag in args:
            self.config['_runtime_silent'] = True
            self.warnings.append(f"Silent mode enabled via CLI flag {silent_flag}")
            
        # Log level flag
        for i, arg in enumerate(args):
            if arg.startswith('--log-level='):
                level = arg.split('=')[1].upper()
                if level in self.config['levels']['hierarchy']:
                    original_level = self.config['levels']['default']
                    self.config['levels']['default'] = level
                    self.warnings.append(f"Log level overridden: {original_level} -> {level} (via CLI)")
                else:
                    self.warnings.append(f"Invalid CLI log level '{level}', using default")
            elif arg == '--log-level' and i + 1 < len(args):
                level = args[i + 1].upper()
                if level in self.config['levels']['hierarchy']:
                    original_level = self.config['levels']['default']
                    self.config['levels']['default'] = level
                    self.warnings.append(f"Log level overridden: {original_level} -> {level} (via CLI)")
                else:
                    self.warnings.append(f"Invalid CLI log level '{level}', using default")
    
    def _handle_config_error(self, error: Exception):
        """Handle configuration loading errors gracefully."""
        error_msg = f"Logger config error: {str(error)}. Using defaults."
        self.warnings.append(error_msg)
        
        # Try to write to stderr as fallback
        try:
            sys.stderr.write(f"{error_msg}\n")
        except:
            # If even stderr fails, we'll just continue silently
            pass


# Global config loader instance
_config_loader = ConfigLoader()


def get_config() -> Dict[str, Any]:
    """Get the current logger configuration."""
    if _config_loader.config is None:
        _config_loader.load()
    return _config_loader.config


def reload_config() -> Dict[str, Any]:
    """Reload configuration from file."""
    return _config_loader.load()
