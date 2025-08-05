# Logger Package
# Zero-touch logging solution for Python and TypeScript

# Import Python implementation when in Python environment
try:
    from .python.factory import log, Logger, LoggerFactory
    from .python.config import get_config, reload_config
    from .python.instrumentation import BaseService, BaseController, BaseHandler, LoggedClass
    from .python.instrumentation import logged_class, wrap_instance
    from .python.middleware import RequestTracker
    
    # Make available at package level
    __all__ = [
        'log', 'Logger', 'LoggerFactory',
        'get_config', 'reload_config',
        'BaseService', 'BaseController', 'BaseHandler', 'LoggedClass',
        'logged_class', 'wrap_instance',
        'RequestTracker'
    ]
    
except ImportError:
    # Not in Python environment or missing dependencies
    pass