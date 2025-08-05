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
#   from logger.factory import log, Logger, LoggerFactory
#   log.info("Message")  # Global logger instance
#   logger = LoggerFactory.get_logger("custom")  # Named logger
# ===================================================================

# ===================================================================
# AUTO-INSTRUMENTATION SYSTEM
# ===================================================================
# Purpose: Automatic method wrapping for zero-touch logging
# Dependencies: re, functools, inspect
#
# Key Components:
# - PatternMatcher: Wildcard and regex pattern matching for class names
# - MethodWrapper: Wraps methods with entry/exit/exception logging
# - LoggedMeta: Metaclass that auto-instruments matching classes
# - LoggerMixin: Mixin for inheritance-based instrumentation
# - Base classes: LoggedClass, BaseService, BaseController, BaseHandler
#
# Pattern Matching:
# - Wildcard: Base*, *Handler, *Service
# - Regex: ^(Base|Abstract).*, .*Controller$
# - Method patterns: .* (all methods by default)
#
# Silence Control:
# - CLI flags: --silent
# - Environment: LOG_SILENT=true
# - Class attribute: _silent = True
# - Instance parameter: MyClass(silent=True)
#
# Usage:
#   class UserService(BaseService):  # Auto-logged
#       def get_user(self): pass     # Auto-wrapped
#   
#   @logged_class
#   class CustomClass:  # Manual instrumentation
#       def method(self): pass
# ===================================================================

# ===================================================================
# MIDDLEWARE IMPLEMENTATIONS
# ===================================================================
# Purpose: HTTP request/response logging for web frameworks
# Dependencies: time, uuid, traceback
#
# Supported Frameworks:
# - Flask: FlaskLoggingMiddleware
# - Django: DjangoLoggingMiddleware  
# - FastAPI: FastAPILoggingMiddleware
# - WSGI: WSGILoggingMiddleware (generic)
#
# Features:
# - Request correlation IDs
# - Duration tracking (milliseconds)
# - Client IP and User-Agent extraction
# - Error/exception logging
# - Configurable path filtering (skip /health, /ping)
# - Silent mode support
#
# Request Context:
# - request_id: Unique identifier
# - method, path, ip_address, user_agent
# - start_time, duration_ms
# - Custom metadata support
#
# Usage:
#   # Flask
#   create_flask_middleware(app)
#   
#   # Django (settings.py)
#   MIDDLEWARE = ['logger.middleware.DjangoLoggingMiddleware']
#   
#   # Manual tracking
#   with RequestTracker('POST', '/api/endpoint'):
#       process_request()
# ===================================================================