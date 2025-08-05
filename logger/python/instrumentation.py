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
#   from logger import BaseService, logged_class
#   
#   class UserService(BaseService):  # Auto-logged
#       def get_user(self): pass     # Auto-wrapped
#   
#   @logged_class
#   class CustomClass:  # Manual instrumentation
#       def method(self): pass
# ===================================================================

import re
import functools
import inspect
from typing import Dict, Any, Set, List, Callable
from .config import get_config
from .factory import log


class PatternMatcher:
    """Handles pattern matching for class names."""
    
    def __init__(self, config: Dict[str, Any]):
        self.patterns = config['auto_instrument']['patterns']
        self.regex_patterns = config['auto_instrument']['regex_patterns']
        self.method_patterns = config['auto_instrument']['method_patterns']
        
        # Compile regex patterns for efficiency
        self._compiled_regex = []
        for pattern in self.regex_patterns:
            try:
                self._compiled_regex.append(re.compile(pattern))
            except re.error:
                # Skip invalid regex patterns
                pass
    
    def matches_class(self, class_name: str) -> bool:
        """Check if class name matches any instrumentation pattern."""
        # Check wildcard patterns
        for pattern in self.patterns:
            if self._wildcard_match(class_name, pattern):
                return True
        
        # Check regex patterns
        for compiled_pattern in self._compiled_regex:
            if compiled_pattern.match(class_name):
                return True
                
        return False
    
    def matches_method(self, method_name: str) -> bool:
        """Check if method name matches any method pattern."""
        for pattern in self.method_patterns:
            if self._wildcard_match(method_name, pattern):
                return True
        return False
    
    def _wildcard_match(self, text: str, pattern: str) -> bool:
        """Simple wildcard matching with * support."""
        if '*' not in pattern:
            return text == pattern
        
        # Convert wildcard pattern to regex
        regex_pattern = pattern.replace('*', '.*')
        regex_pattern = f'^{regex_pattern}$'
        
        try:
            return bool(re.match(regex_pattern, text))
        except re.error:
            return False


class MethodWrapper:
    """Handles method wrapping and logging."""
    
    @staticmethod
    def wrap_method(original_method: Callable, class_name: str, method_name: str) -> Callable:
        """Wrap a method with logging."""
        @functools.wraps(original_method)
        def wrapper(*args, **kwargs):
            # Check if instance has _silent attribute
            instance_silent = False
            if args and hasattr(args[0], '_silent'):
                instance_silent = getattr(args[0], '_silent', False)
            
            # Skip logging if instance is silent
            if instance_silent:
                return original_method(*args, **kwargs)
            
            # Log method entry
            full_method_name = f"{class_name}.{method_name}"
            log.debug(f"Entering {full_method_name}")
            
            try:
                result = original_method(*args, **kwargs)
                
                # Handle async methods
                if inspect.iscoroutine(result):
                    async def async_wrapper():
                        try:
                            async_result = await result
                            log.debug(f"Exiting {full_method_name}")
                            return async_result
                        except Exception as e:
                            log.error(f"Exception in {full_method_name}", error=str(e))
                            raise
                    return async_wrapper()
                
                log.debug(f"Exiting {full_method_name}")
                return result
                
            except Exception as e:
                log.error(f"Exception in {full_method_name}", error=str(e))
                raise
        
        return wrapper


class LoggedMeta(type):
    """Metaclass that automatically instruments matching classes."""
    
    _pattern_matcher = None
    
    def __new__(mcs, name, bases, namespace, **kwargs):
        # Initialize pattern matcher if needed
        if mcs._pattern_matcher is None:
            config = get_config()
            mcs._pattern_matcher = PatternMatcher(config)
        
        # Check if this class should be instrumented
        if mcs._pattern_matcher.matches_class(name):
            namespace = mcs._instrument_methods(name, namespace)
        
        return super().__new__(mcs, name, bases, namespace)
    
    @classmethod
    def _instrument_methods(mcs, class_name: str, namespace: Dict[str, Any]) -> Dict[str, Any]:
        """Instrument methods in the class namespace."""
        instrumented_namespace = namespace.copy()
        
        for attr_name, attr_value in namespace.items():
            # Skip special methods and non-callables
            if (attr_name.startswith('_') and attr_name.endswith('_')) or not callable(attr_value):
                continue
            
            # Skip if method doesn't match patterns
            if not mcs._pattern_matcher.matches_method(attr_name):
                continue
            
            # Wrap the method
            instrumented_namespace[attr_name] = MethodWrapper.wrap_method(
                attr_value, class_name, attr_name
            )
        
        return instrumented_namespace


class LoggerMixin:
    """Mixin class that provides logging capabilities."""
    
    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        
        # Auto-instrument if class matches patterns
        config = get_config()
        pattern_matcher = PatternMatcher(config)
        
        if pattern_matcher.matches_class(cls.__name__):
            cls._apply_instrumentation()
    
    @classmethod
    def _apply_instrumentation(cls):
        """Apply instrumentation to existing methods."""
        config = get_config()
        pattern_matcher = PatternMatcher(config)
        
        for attr_name in dir(cls):
            # Skip special methods and non-methods
            if attr_name.startswith('_') and attr_name.endswith('_'):
                continue
                
            attr_value = getattr(cls, attr_name)
            if not callable(attr_value) or hasattr(attr_value, '_instrumented'):
                continue
            
            # Skip if method doesn't match patterns
            if not pattern_matcher.matches_method(attr_name):
                continue
            
            # Wrap the method
            wrapped_method = MethodWrapper.wrap_method(
                attr_value, cls.__name__, attr_name
            )
            wrapped_method._instrumented = True
            setattr(cls, attr_name, wrapped_method)


# Base classes that automatically get instrumented
class LoggedClass(metaclass=LoggedMeta):
    """Base class for automatic logging instrumentation."""
    pass


class BaseService(LoggedClass):
    """Base service class with logging."""
    pass


class BaseController(LoggedClass):
    """Base controller class with logging."""
    pass


class BaseHandler(LoggedClass):
    """Base handler class with logging."""
    pass


# Decorator for manual instrumentation
def logged_class(cls):
    """Class decorator to enable logging on any class."""
    config = get_config()
    pattern_matcher = PatternMatcher(config)
    
    # Force instrumentation regardless of name patterns
    for attr_name in dir(cls):
        if attr_name.startswith('_') and attr_name.endswith('_'):
            continue
            
        attr_value = getattr(cls, attr_name)
        if not callable(attr_value) or hasattr(attr_value, '_instrumented'):
            continue
        
        if pattern_matcher.matches_method(attr_name):
            wrapped_method = MethodWrapper.wrap_method(
                attr_value, cls.__name__, attr_name
            )
            wrapped_method._instrumented = True
            setattr(cls, attr_name, wrapped_method)
    
    return cls


# Function to wrap existing instances
def wrap_instance(instance, silent: bool = False):
    """Wrap an existing instance with logging."""
    if silent:
        instance._silent = True
    
    config = get_config()
    pattern_matcher = PatternMatcher(config)
    class_name = instance.__class__.__name__
    
    for attr_name in dir(instance):
        if attr_name.startswith('_') and attr_name.endswith('_'):
            continue
            
        attr_value = getattr(instance, attr_name)
        if not callable(attr_value) or hasattr(attr_value, '_instrumented'):
            continue
        
        if pattern_matcher.matches_method(attr_name):
            wrapped_method = MethodWrapper.wrap_method(
                attr_value, class_name, attr_name
            )
            wrapped_method._instrumented = True
            setattr(instance, attr_name, wrapped_method)
    
    return instance
