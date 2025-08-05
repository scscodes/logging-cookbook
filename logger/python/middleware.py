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
#   from logger.middleware import create_flask_middleware
#   create_flask_middleware(app)
#   
#   # Django (settings.py)
#   MIDDLEWARE = ['logger.middleware.DjangoLoggingMiddleware']
#   
#   # Manual tracking
#   from logger import RequestTracker
#   with RequestTracker('POST', '/api/endpoint'):
#       process_request()
# ===================================================================

import time
import uuid
import traceback
from typing import Dict, Any, Optional, Callable, Awaitable, Union
from .factory import log
from .config import get_config


class RequestContext:
    """Context object for tracking request information."""
    
    def __init__(self, request_id: Optional[str] = None):
        self.request_id = request_id or str(uuid.uuid4())[:8]
        self.start_time = time.time()
        self.method = None
        self.path = None
        self.user_agent = None
        self.ip_address = None
        self.user_id = None
        self.metadata = {}
    
    def to_dict(self) -> Dict[str, Any]:
        """Convert context to dictionary for logging."""
        return {
            'request_id': self.request_id,
            'method': self.method,
            'path': self.path,
            'user_agent': self.user_agent,
            'ip_address': self.ip_address,
            'user_id': self.user_id,
            'duration_ms': round((time.time() - self.start_time) * 1000, 2),
            **self.metadata
        }


class BaseMiddleware:
    """Base class for logging middleware."""
    
    def __init__(self, silent: bool = False):
        self.config = get_config()
        self.silent = silent or self.config.get('_runtime_silent', False)
    
    def _should_log_request(self, context: RequestContext) -> bool:
        """Determine if request should be logged."""
        if self.silent:
            return False
        
        # Skip health checks and similar
        skip_paths = ['/health', '/ping', '/status', '/metrics']
        if context.path and any(context.path.startswith(path) for path in skip_paths):
            return False
        
        return True
    
    def _log_request_start(self, context: RequestContext):
        """Log request start."""
        if not self._should_log_request(context):
            return
        
        log.info(
            f"Request started: {context.method} {context.path}",
            **context.to_dict()
        )
    
    def _log_request_end(self, context: RequestContext, status_code: int = 200, error: Optional[str] = None):
        """Log request completion."""
        if not self._should_log_request(context):
            return
        
        log_data = context.to_dict()
        log_data['status_code'] = status_code
        
        if error:
            log_data['error'] = error
            log.error(
                f"Request failed: {context.method} {context.path} - {status_code}",
                **log_data
            )
        else:
            level = 'warn' if status_code >= 400 else 'info'
            getattr(log, level)(
                f"Request completed: {context.method} {context.path} - {status_code}",
                **log_data
            )


# Flask Middleware
class FlaskLoggingMiddleware(BaseMiddleware):
    """Flask middleware for request logging."""
    
    def __init__(self, app=None, silent: bool = False):
        super().__init__(silent)
        self.app = app
        if app:
            self.init_app(app)
    
    def init_app(self, app):
        """Initialize Flask app with logging middleware."""
        app.before_request(self._before_request)
        app.after_request(self._after_request)
        app.errorhandler(Exception)(self._handle_exception)
    
    def _before_request(self):
        """Flask before_request handler."""
        from flask import request, g
        
        context = RequestContext()
        context.method = request.method
        context.path = request.path
        context.user_agent = request.headers.get('User-Agent')
        context.ip_address = request.remote_addr
        
        g.log_context = context
        self._log_request_start(context)
    
    def _after_request(self, response):
        """Flask after_request handler."""
        from flask import g
        
        if hasattr(g, 'log_context'):
            self._log_request_end(g.log_context, response.status_code)
        
        return response
    
    def _handle_exception(self, error):
        """Flask error handler."""
        from flask import g
        
        if hasattr(g, 'log_context'):
            self._log_request_end(
                g.log_context, 
                status_code=500,
                error=str(error)
            )
        
        raise error


# Django Middleware
class DjangoLoggingMiddleware(BaseMiddleware):
    """Django middleware for request logging."""
    
    def __init__(self, get_response, silent: bool = False):
        super().__init__(silent)
        self.get_response = get_response
    
    def __call__(self, request):
        """Process Django request."""
        context = RequestContext()
        context.method = request.method
        context.path = request.path
        context.user_agent = request.META.get('HTTP_USER_AGENT')
        context.ip_address = self._get_client_ip(request)
        
        # Add to request for access in views
        request.log_context = context
        
        self._log_request_start(context)
        
        try:
            response = self.get_response(request)
            self._log_request_end(context, response.status_code)
            return response
        except Exception as error:
            self._log_request_end(context, status_code=500, error=str(error))
            raise
    
    def _get_client_ip(self, request):
        """Extract client IP from Django request."""
        x_forwarded_for = request.META.get('HTTP_X_FORWARDED_FOR')
        if x_forwarded_for:
            return x_forwarded_for.split(',')[0]
        return request.META.get('REMOTE_ADDR')


# FastAPI Middleware
class FastAPILoggingMiddleware(BaseMiddleware):
    """FastAPI middleware for request logging."""
    
    async def __call__(self, request, call_next):
        """Process FastAPI request."""
        context = RequestContext()
        context.method = request.method
        context.path = request.url.path
        context.user_agent = request.headers.get('user-agent')
        context.ip_address = request.client.host if request.client else None
        
        # Add to request state
        request.state.log_context = context
        
        self._log_request_start(context)
        
        try:
            response = await call_next(request)
            self._log_request_end(context, response.status_code)
            return response
        except Exception as error:
            self._log_request_end(context, status_code=500, error=str(error))
            raise


# WSGI Middleware (for any WSGI app)
class WSGILoggingMiddleware(BaseMiddleware):
    """Generic WSGI middleware for request logging."""
    
    def __init__(self, app, silent: bool = False):
        super().__init__(silent)
        self.app = app
    
    def __call__(self, environ, start_response):
        """WSGI application interface."""
        context = RequestContext()
        context.method = environ.get('REQUEST_METHOD')
        context.path = environ.get('PATH_INFO')
        context.user_agent = environ.get('HTTP_USER_AGENT')
        context.ip_address = environ.get('REMOTE_ADDR')
        
        self._log_request_start(context)
        
        # Capture response for logging
        status_code = [200]  # Mutable container
        
        def custom_start_response(status, headers, exc_info=None):
            status_code[0] = int(status.split()[0])
            return start_response(status, headers, exc_info)
        
        try:
            response = self.app(environ, custom_start_response)
            self._log_request_end(context, status_code[0])
            return response
        except Exception as error:
            self._log_request_end(context, status_code=500, error=str(error))
            raise


# Utility functions for easy setup
def create_flask_middleware(app, silent: bool = False):
    """Create and attach Flask middleware."""
    return FlaskLoggingMiddleware(app, silent=silent)


def create_django_middleware(silent: bool = False):
    """Create Django middleware class."""
    class ConfiguredDjangoMiddleware(DjangoLoggingMiddleware):
        def __init__(self, get_response):
            super().__init__(get_response, silent=silent)
    
    return ConfiguredDjangoMiddleware


def create_fastapi_middleware(silent: bool = False):
    """Create FastAPI middleware instance."""
    return FastAPILoggingMiddleware(silent=silent)


def create_wsgi_middleware(app, silent: bool = False):
    """Create WSGI middleware wrapper."""
    return WSGILoggingMiddleware(app, silent=silent)


# Context manager for manual request tracking
class RequestTracker:
    """Context manager for manual request tracking."""
    
    def __init__(self, method: str, path: str, **kwargs):
        self.context = RequestContext()
        self.context.method = method
        self.context.path = path
        for key, value in kwargs.items():
            setattr(self.context, key, value)
        self.middleware = BaseMiddleware()
    
    def __enter__(self):
        self.middleware._log_request_start(self.context)
        return self.context
    
    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type:
            self.middleware._log_request_end(
                self.context, 
                status_code=500, 
                error=str(exc_val)
            )
        else:
            self.middleware._log_request_end(self.context)


# Function decorator for request tracking
def track_request(method: str = 'FUNCTION', path: str = None):
    """Decorator for tracking function calls as requests."""
    def decorator(func):
        def wrapper(*args, **kwargs):
            func_path = path or f"{func.__module__}.{func.__qualname__}"
            
            with RequestTracker(method, func_path) as context:
                context.metadata.update({
                    'args_count': len(args),
                    'kwargs_keys': list(kwargs.keys())
                })
                return func(*args, **kwargs)
        
        return wrapper
    return decorator
