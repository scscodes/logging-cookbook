# ===================================================================
# LOGGER FACTORY & CORE HANDLERS
# ===================================================================
# Purpose: Core logging implementation with handlers and formatters
# Dependencies: sys, os, inspect, functools, datetime, pathlib, glob
#
# Key Components:
# - LogLevel: Level constants and utilities
# - LogContext: Caller info extraction and metadata injection
# - LogHandler: Base class for output handlers
# - ConsoleHandler: Console output with stderr/stdout routing
# - FileHandler: File output with rotation support
# - Logger: Main logging class with level filtering
# - LoggerFactory: Singleton factory for logger instances
#
# Handler Features:
# - Per-handler level overrides (inherit from global or specify)
# - Automatic file rotation (size-based and time-based)
# - Graceful error handling with fallbacks
# - Structured logging format: [LEVEL][TIME TZ][function][line]
#
# Usage:
#   from logger import log, Logger, LoggerFactory
#   log.info("Message")  # Global logger instance
#   logger = LoggerFactory.get_logger("custom")  # Named logger
# ===================================================================

import sys
import os
import inspect
import functools
from datetime import datetime, timezone
import time
import glob
from pathlib import Path
from typing import Dict, Any, Optional, Callable, Union
from .config import get_config


class LogLevel:
    """Log level constants and utilities."""
    TRACE = 0
    DEBUG = 1
    INFO = 2
    WARN = 3
    ERROR = 4
    FATAL = 5
    
    _LEVEL_MAP = {
        'TRACE': TRACE,
        'DEBUG': DEBUG,
        'INFO': INFO,
        'WARN': WARN,
        'ERROR': ERROR,
        'FATAL': FATAL
    }
    
    @classmethod
    def from_string(cls, level: str) -> int:
        return cls._LEVEL_MAP.get(level.upper(), cls.INFO)
    
    @classmethod
    def to_string(cls, level: int) -> str:
        for name, value in cls._LEVEL_MAP.items():
            if value == level:
                return name
        return 'INFO'


class LogContext:
    """Handles context extraction and metadata injection."""
    
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        
    def get_caller_info(self, skip_frames: int = 2) -> Dict[str, Any]:
        """Extract caller information from stack."""
        try:
            frame = inspect.currentframe()
            for _ in range(skip_frames):
                if frame is not None:
                    frame = frame.f_back
            
            if frame is not None:
                return {
                    'file': os.path.basename(frame.f_code.co_filename),
                    'line': frame.f_lineno,
                    'function': frame.f_code.co_name
                }
        except Exception:
            pass
        
        return {'file': 'unknown', 'line': 0, 'function': 'unknown'}
    
    def build_log_entry(self, level: str, message: str, **kwargs) -> Dict[str, Any]:
        """Build complete log entry with context."""
        entry = {
            'level': level,
            'message': message
        }
        
        # Add timestamp based on config
        timestamp_format = self.config['output']['formats']['structured'].get('timestamp', 'short')
        timezone_setting = self.config['output']['formats']['structured'].get('timezone', 'UTC')
        
        if timestamp_format != 'none':
            entry['timestamp'] = self._format_timestamp(timestamp_format, timezone_setting)
        
        # Add caller info if configured
        if self.config['context']['auto_inject']:
            if 'caller_info' in self.config['context']['auto_inject']:
                entry['caller'] = self.get_caller_info()
        
        # Add custom fields
        entry.update(self.config['context']['custom_fields'])
        
        # Add provided kwargs
        entry.update(kwargs)
        
        return entry
    
    def _format_timestamp(self, format_type: str, timezone_setting: str) -> str:
        """Format timestamp according to config."""
        try:
            if timezone_setting == 'UTC':
                dt = datetime.now(timezone.utc)
                tz_abbrev = 'UTC'
            elif timezone_setting == 'local':
                dt = datetime.now()
                # Get timezone abbreviation (EST, PST, etc.)
                tz_abbrev = dt.strftime('%Z')
                if not tz_abbrev:
                    # Fallback if %Z doesn't work
                    import time
                    tz_abbrev = time.tzname[time.daylight] if time.daylight else time.tzname[0]
                if not tz_abbrev:
                    tz_abbrev = 'LOCAL'
            else:
                # Handle specific timezone names if needed
                dt = datetime.now(timezone.utc)
                tz_abbrev = timezone_setting
            
            if format_type == 'iso8601':
                return f"{dt.isoformat()} {tz_abbrev}"
            elif format_type == 'short':
                return f"{dt.strftime('%H:%M:%S')} {tz_abbrev}"
            else:
                return f"{dt.isoformat()} {tz_abbrev}"
        except Exception:
            # Fallback to simple format
            return f"{time.strftime('%H:%M:%S')} LOCAL"


class LogHandler:
    """Base class for log output handlers."""
    
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.enabled = config.get('enabled', True)
    
    def handle(self, entry: Dict[str, Any]) -> None:
        """Handle a log entry. Override in subclasses."""
        raise NotImplementedError
    
    def should_handle(self, level: str) -> bool:
        """Check if this handler should handle the given log level."""
        if not self.enabled:
            return False
        
        level_value = LogLevel.from_string(level)
        handler_level = LogLevel.from_string(self.config.get('level', 'INFO')) if self.config.get('level') != 'inherit' else LogLevel.INFO
        
        return level_value >= handler_level
    
    def format_entry(self, entry: Dict[str, Any]) -> str:
        """Format log entry for output."""
        # New format: [LEVEL][TIME TIMEZONE][location...][###]
        level = entry.get('level', 'INFO')
        timestamp = entry.get('timestamp', '')
        message = entry.get('message', '')
        caller = entry.get('caller', {})
        
        # Build parts
        level_part = f"[{level}]"
        time_part = f"[{timestamp}]" if timestamp else ""
        
        # Build location part (function/class info)
        location_part = ""
        if caller:
            func_name = caller.get('function', 'unknown')
            location_part = f"[{func_name}]"
        
        # Build line part
        line_part = ""
        if caller and caller.get('line'):
            line_part = f"[{caller.get('line')}]"
        
        return f"{level_part}{time_part}{location_part}{line_part} {message}"


class ConsoleHandler(LogHandler):
    """Console output handler."""
    
    def handle(self, entry: Dict[str, Any]) -> None:
        if not self.should_handle(entry.get('level', 'INFO')):
            return
            
        try:
            formatted = self.format_entry(entry)
            if entry.get('level') in ['ERROR', 'FATAL']:
                sys.stderr.write(formatted + '\n')
                sys.stderr.flush()
            else:
                sys.stdout.write(formatted + '\n')
                sys.stdout.flush()
        except Exception:
            # Fallback - never let handler errors break the application
            try:
                sys.stderr.write(f"Logger error: {entry.get('message', 'Unknown')}\n")
            except:
                pass



class FileHandler(LogHandler):
    """File output handler with rotation support."""
    
    def __init__(self, config: Dict[str, Any], global_level: int):
        super().__init__(config, global_level)
        self.path = config.get('path', './app.log')
        self.rotation_config = config.get('rotation', {})
        self.rotation_enabled = self.rotation_config.get('enabled', False)
        self.max_size_mb = self.rotation_config.get('max_size_mb', 10)
        self.max_files = self.rotation_config.get('max_files', 5)
        self.rotation_time = self.rotation_config.get('rotation_time', 'daily')
        
        # Ensure directory exists
        self._ensure_directory()
        
        # Track last rotation check for time-based rotation
        self._last_rotation_check = datetime.now()
        
    def _ensure_directory(self):
        """Ensure log directory exists."""
        try:
            log_dir = Path(self.path).parent
            log_dir.mkdir(parents=True, exist_ok=True)
        except Exception:
            # Fall back to current directory if can't create log dir
            self.path = './app.log'
    
    def handle(self, entry: Dict[str, Any]) -> None:
        if not self.should_handle(entry.get('level', 'INFO')):
            return
            
        try:
            # Check if rotation is needed
            if self.rotation_enabled:
                self._check_rotation()
            
            formatted = self.format_entry(entry)
            with open(self.path, 'a', encoding='utf-8') as f:
                f.write(formatted + '\n')
                f.flush()  # Ensure immediate write
                
        except Exception:
            # Fallback to console on file errors
            try:
                sys.stderr.write(f"File logging failed: {entry.get('message', 'Unknown')}\n")
            except:
                pass
    
    def _check_rotation(self):
        """Check if log rotation is needed."""
        try:
            # Size-based rotation
            if os.path.exists(self.path):
                file_size_mb = os.path.getsize(self.path) / (1024 * 1024)
                if file_size_mb >= self.max_size_mb:
                    self._rotate_by_size()
                    return
            
            # Time-based rotation
            if self._should_rotate_by_time():
                self._rotate_by_time()
                
        except Exception:
            # Don't let rotation errors break logging
            pass
    
    def _should_rotate_by_time(self) -> bool:
        """Check if time-based rotation is needed."""
        now = datetime.now()
        
        if self.rotation_time == 'hourly':
            return now.hour != self._last_rotation_check.hour
        elif self.rotation_time == 'daily':
            return now.date() != self._last_rotation_check.date()
        elif self.rotation_time == 'weekly':
            return now.isocalendar()[1] != self._last_rotation_check.isocalendar()[1]
        elif self.rotation_time == 'monthly':
            return now.month != self._last_rotation_check.month
        
        return False
    
    def _rotate_by_size(self):
        """Rotate log file based on size."""
        if not os.path.exists(self.path):
            return
        
        # Generate timestamp for rotated file
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
        base_path = Path(self.path)
        rotated_path = base_path.parent / f"{base_path.stem}_{timestamp}{base_path.suffix}"
        
        try:
            # Move current file to rotated name
            os.rename(self.path, str(rotated_path))
            
            # Clean up old files
            self._cleanup_old_files()
            
        except Exception:
            pass
    
    def _rotate_by_time(self):
        """Rotate log file based on time."""
        if not os.path.exists(self.path):
            return
        
        # Generate timestamp for rotated file
        if self.rotation_time == 'hourly':
            timestamp = self._last_rotation_check.strftime('%Y%m%d_%H')
        elif self.rotation_time == 'daily':
            timestamp = self._last_rotation_check.strftime('%Y%m%d')
        elif self.rotation_time == 'weekly':
            timestamp = self._last_rotation_check.strftime('%Y_W%U')
        elif self.rotation_time == 'monthly':
            timestamp = self._last_rotation_check.strftime('%Y%m')
        else:
            timestamp = self._last_rotation_check.strftime('%Y%m%d_%H%M%S')
        
        base_path = Path(self.path)
        rotated_path = base_path.parent / f"{base_path.stem}_{timestamp}{base_path.suffix}"
        
        try:
            # Only rotate if file has content
            if os.path.getsize(self.path) > 0:
                os.rename(self.path, str(rotated_path))
            
            # Update last rotation check
            self._last_rotation_check = datetime.now()
            
            # Clean up old files
            self._cleanup_old_files()
            
        except Exception:
            pass
    
    def _cleanup_old_files(self):
        """Remove old log files beyond max_files limit."""
        try:
            base_path = Path(self.path)
            pattern = f"{base_path.stem}_*{base_path.suffix}"
            log_files = glob.glob(str(base_path.parent / pattern))
            
            # Sort by modification time (oldest first)
            log_files.sort(key=lambda x: os.path.getmtime(x))
            
            # Remove excess files
            files_to_remove = len(log_files) - self.max_files + 1  # +1 for current log
            if files_to_remove > 0:
                for file_path in log_files[:files_to_remove]:
                    try:
                        os.remove(file_path)
                    except Exception:
                        pass
                        
        except Exception:
            pass


class Logger:
    """Main logger class."""
    
    def __init__(self, config: Dict[str, Any]):
        self.config = config
        self.context = LogContext(config)
        self.handlers = self._setup_handlers()
        self.min_level = LogLevel.from_string(config['levels']['default'])
        self._silent = config.get('_runtime_silent', False)
        
        # Log the config state on initialization
        self._log_config_state()
        
    def _log_config_state(self):
        """Log the current configuration state for debugging."""
        try:
            meta = self.config.get('_meta', {})
            
            # Build config summary
            summary = {
                'config_source': meta.get('config_path', 'unknown'),
                'environment': meta.get('environment', 'unknown'),
                'level': self.config['levels']['default'],
                'silent_mode': self._silent,
                'handlers': [h.get('type', 'unknown') for h in self.config['output']['handlers']],
                'auto_instrument_patterns': self.config['auto_instrument']['patterns']
            }
            
            # Create multi-line formatted output for better readability
            lines = [
                "Logger Configuration:",
                f"  Source: {summary['config_source']}",
                f"  Environment: {summary['environment']}",
                f"  Level: {summary['level']}",
                f"  Silent: {summary['silent_mode']}",
                f"  Handlers: {', '.join(summary['handlers'])}",
                f"  Auto-instrument: {', '.join(summary['auto_instrument_patterns'])}"
            ]
            
            # Add warnings section
            warnings = meta.get('warnings', [])
            if warnings:
                lines.append("  Warnings:")
                for warning in warnings:
                    lines.append(f"    - {warning}")
                    
            # Add error section
            if 'error' in meta:
                lines.append("  Config Error:")
                lines.append(f"    {meta['error']}")
            
            # Force this to always log (bypass silence and level checks)
            for line in lines:
                entry = self.context.build_log_entry('INFO', line)
                for handler in self.handlers:
                    handler.handle(entry)
                
        except Exception:
            # Never let config logging break initialization
            pass
        
    def _setup_handlers(self) -> list:
        """Initialize configured handlers."""
        handlers = []
        
        for handler_config in self.config['output']['handlers']:
            handler_type = handler_config.get('type', 'console')
            
            if handler_type == 'console':
                handlers.append(ConsoleHandler(handler_config, self.min_level))
            elif handler_type == 'file':
                handlers.append(FileHandler(handler_config, self.min_level))
                
        # Ensure at least one handler exists
        if not handlers:
            default_console_config = {'enabled': True, 'format': 'structured', 'level': 'inherit'}
            handlers.append(ConsoleHandler(default_console_config, self.min_level))
            
        return handlers
    
    def _should_log(self, level: str) -> bool:
        """Check if message should be logged based on level and silence."""
        if self._silent:
            return False
            
        return LogLevel.from_string(level) >= self.min_level
    
    def _log(self, level: str, message: str, **kwargs):
        """Internal logging method."""
        if not self._should_log(level):
            return
            
        try:
            entry = self.context.build_log_entry(level, message, **kwargs)
            
            for handler in self.handlers:
                handler.handle(entry)
        except Exception:
            # Logger should never break the application
            try:
                sys.stderr.write(f"Logger internal error: {message}\n")
            except:
                pass
    
    def trace(self, message: str, **kwargs):
        """Log trace message."""
        self._log('TRACE', message, **kwargs)
    
    def debug(self, message: str, **kwargs):
        """Log debug message."""
        self._log('DEBUG', message, **kwargs)
        
    def info(self, message: str, **kwargs):
        """Log info message."""
        self._log('INFO', message, **kwargs)
        
    def warn(self, message: str, **kwargs):
        """Log warning message."""
        self._log('WARN', message, **kwargs)
        
    def error(self, message: str, **kwargs):
        """Log error message."""
        self._log('ERROR', message, **kwargs)
        
    def fatal(self, message: str, **kwargs):
        """Log fatal message."""
        self._log('FATAL', message, **kwargs)
    
    def set_silent(self, silent: bool):
        """Set silent mode."""
        self._silent = silent
        
    def set_level(self, level: str):
        """Set minimum log level."""
        self.min_level = LogLevel.from_string(level)
    
    def silence(self):
        """Context manager for temporary silence."""
        return SilenceContext(self)


class SilenceContext:
    """Context manager for temporary logging silence."""
    
    def __init__(self, logger: Logger):
        self.logger = logger
        self.original_silent = logger._silent
        
    def __enter__(self):
        self.logger._silent = True
        return self
        
    def __exit__(self, exc_type, exc_val, exc_tb):
        self.logger._silent = self.original_silent


class LoggerFactory:
    """Factory for creating and managing logger instances."""
    
    _instances: Dict[str, Logger] = {}
    _config = None
    
    @classmethod
    def get_logger(cls, name: Optional[str] = None) -> Logger:
        """Get or create a logger instance."""
        if cls._config is None:
            cls._config = get_config()
            
        instance_name = name or cls._config['logger']['name']
        
        if instance_name not in cls._instances:
            cls._instances[instance_name] = Logger(cls._config)
            
        return cls._instances[instance_name]
    
    @classmethod
    def reload_config(cls):
        """Reload configuration and update all instances."""
        from .config import reload_config
        cls._config = reload_config()
        
        # Update existing instances
        for instance in cls._instances.values():
            instance.config = cls._config
            instance.handlers = instance._setup_handlers()
            instance.min_level = LogLevel.from_string(cls._config['levels']['default'])
            instance._silent = cls._config.get('_runtime_silent', instance._silent)


# Global logger instance
log = LoggerFactory.get_logger()


# Decorator functions
def track(func: Callable) -> Callable:
    """Decorator that logs function entry and exit."""
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        func_name = f"{func.__module__}.{func.__qualname__}"
        log.debug(f"Entering {func_name}")
        
        try:
            result = func(*args, **kwargs)
            log.debug(f"Exiting {func_name}")
            return result
        except Exception as e:
            log.error(f"Exception in {func_name}", error=str(e))
            raise
            
    return wrapper


def audit(include_args: bool = False, level: str = "INFO") -> Callable:
    """Decorator that logs function calls for audit purposes."""
    def decorator(func: Callable) -> Callable:
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            func_name = f"{func.__module__}.{func.__qualname__}"
            
            log_data = {'function': func_name}
            if include_args:
                log_data['args'] = str(args)
                log_data['kwargs'] = str(kwargs)
            
            getattr(log, level.lower())(f"Audit: {func_name} called", **log_data)
            
            return func(*args, **kwargs)
            
        return wrapper
    return decorator
