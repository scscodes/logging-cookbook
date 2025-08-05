# Logger - Advanced Usage Guide

## Table of Contents

1. [Custom Configuration](#custom-configuration)
2. [Pattern Matching & Auto-Instrumentation](#pattern-matching--auto-instrumentation)
3. [Handler-Level Configuration](#handler-level-configuration)
4. [File Rotation Strategies](#file-rotation-strategies)
5. [Framework-Specific Integration](#framework-specific-integration)
6. [Manual Instrumentation](#manual-instrumentation)
7. [Performance Optimization](#performance-optimization)
8. [Environment-Specific Configs](#environment-specific-configs)
9. [Error Handling & Fallbacks](#error-handling--fallbacks)
10. [Custom Handlers](#custom-handlers)

## Custom Configuration

### Environment-Specific Configs

**Development environment:**
```yaml
# .log-config.dev.yaml
levels:
  default: "DEBUG"
output:
  handlers:
    - type: console
      level: "DEBUG"
    - type: file
      enabled: true
      level: "DEBUG"
      path: ./logs/dev.log
```

**Production environment:**
```yaml
# .log-config.prod.yaml
levels:
  default: "WARN"
output:
  handlers:
    - type: console
      level: "ERROR"  # Only errors to console
    - type: file
      enabled: true
      level: "WARN"   # Warnings+ to file
      path: /var/log/app/production.log
      rotation:
        enabled: true
        max_size_mb: 100
        max_files: 30
        rotation_time: daily
```

### Runtime Configuration Updates

```python
# Python
from logger.config import reload_config
from logger.factory import LoggerFactory

# Modify config and reload
config = get_config()
config['levels']['default'] = 'DEBUG'
LoggerFactory.reload_config()
```

```typescript
// TypeScript
import { reloadConfig } from './logger/config';
import { LoggerFactory } from './logger/factory';

// Modify and reload
const config = getConfig();
config.levels.default = 'DEBUG';
LoggerFactory.reloadConfig();
```

## Pattern Matching & Auto-Instrumentation

### Custom Pattern Configuration

```yaml
auto_instrument:
  patterns:
    - "Base*"           # BaseService, BaseController
    - "*Handler"        # EventHandler, RequestHandler
    - "*Manager"        # UserManager, FileManager
    - "LoggedClass"     # Explicit class name
  
  regex_patterns:
    - "^(Base|Abstract).*"     # Starts with Base or Abstract
    - ".*Controller$"          # Ends with Controller
    - "^API.*Service$"         # API prefix + Service suffix
  
  method_patterns:
    - "^process_.*"            # Methods starting with process_
    - ".*_handler$"            # Methods ending with _handler
    - "get|set|create|delete"  # CRUD operations
```

### Custom Base Classes

```python
# Python
from logger.instrumentation import LoggedMeta

class APIBase(metaclass=LoggedMeta):
    """Custom base class with automatic logging"""
    pass

class DataProcessor(APIBase):  # Automatically instrumented
    def transform_data(self):  # Auto-logged
        pass
```

```typescript
// TypeScript  
import { autoInstrument } from './logger/instrumentation';

@autoInstrument
class APIBase {
    // Custom base class
}

class DataProcessor extends APIBase {  // Automatically instrumented
    transformData() {  // Auto-logged
        return processedData;
    }
}
```

## Handler-Level Configuration

### Multiple Files with Different Purposes

```yaml
output:
  handlers:
    - type: console
      level: "WARN"
      
    - type: file
      level: "ERROR"
      path: ./logs/errors.log
      rotation:
        enabled: true
        max_size_mb: 50
        
    - type: file
      level: "DEBUG"
      path: ./logs/debug.log
      rotation:
        enabled: true
        rotation_time: hourly
        max_files: 24
        
    - type: file
      level: "INFO"
      path: ./logs/audit.log
      rotation:
        enabled: true
        rotation_time: daily
        max_files: 365
```

### Handler-Specific Formatting

```python
# Python - Custom handler
class JSONFileHandler(FileHandler):
    def format_entry(self, entry):
        import json
        return json.dumps(entry)

# Register custom handler
class Logger:
    def _setup_handlers(self):
        # ... existing logic
        elif handler_type == 'json_file':
            handlers.append(JSONFileHandler(handler_config, self.min_level))
```

## File Rotation Strategies

### High-Volume Applications

```yaml
# Hourly rotation for high traffic
rotation:
  enabled: true
  max_size_mb: 500     # Large files before rotation
  rotation_time: hourly
  max_files: 168       # 1 week of hourly files
```

### Long-Term Archival

```yaml
# Monthly rotation for archival
rotation:
  enabled: true
  max_size_mb: 1000    # Large monthly files
  rotation_time: monthly
  max_files: 36        # 3 years of history
```

### Size-Priority Rotation

```yaml
# Aggressive size management
rotation:
  enabled: true
  max_size_mb: 10      # Small files
  rotation_time: daily # But also daily
  max_files: 100       # Many small files
```

## Framework-Specific Integration

### Flask with Custom Context

```python
from flask import g, request
from logger.middleware import FlaskLoggingMiddleware

class CustomFlaskMiddleware(FlaskLoggingMiddleware):
    def _before_request(self):
        super()._before_request()
        
        # Add custom context
        if hasattr(g, 'log_context'):
            g.log_context.user_id = request.headers.get('X-User-ID')
            g.log_context.correlation_id = request.headers.get('X-Correlation-ID')
```

### Django with Database Integration

```python
from logger.middleware import DjangoLoggingMiddleware

class DatabaseLoggingMiddleware(DjangoLoggingMiddleware):
    def __call__(self, request):
        response = super().__call__(request)
        
        # Log to database
        if hasattr(request, 'log_context'):
            RequestLog.objects.create(
                request_id=request.log_context.request_id,
                duration=request.log_context.to_dict()['duration_ms'],
                status_code=response.status_code
            )
        
        return response
```

### FastAPI with Background Tasks

```python
from fastapi import BackgroundTasks
from logger.middleware import FastAPILoggingMiddleware

class BackgroundLoggingMiddleware(FastAPILoggingMiddleware):
    async def __call__(self, request, call_next):
        response = await super().__call__(request, call_next)
        
        # Queue background analytics
        if hasattr(request.state, 'log_context'):
            background_tasks = BackgroundTasks()
            background_tasks.add_task(
                analyze_request, 
                request.state.log_context.to_dict()
            )
        
        return response
```

## Manual Instrumentation

### Selective Method Wrapping

```python
# Python
class DataService:
    @log.track
    def critical_operation(self):
        """Only this method gets logged"""
        pass
    
    def internal_helper(self):
        """Not logged"""
        pass

# Wrap existing instances
legacy_service = LegacyService()
logged_service = wrap_instance(legacy_service, silent=False)
```

### Custom Decorators

```python
# Python
def log_performance(threshold_ms=1000):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            start = time.time()
            result = func(*args, **kwargs)
            duration = (time.time() - start) * 1000
            
            if duration > threshold_ms:
                log.warn(f"Slow operation: {func.__name__}", 
                        duration_ms=duration, threshold=threshold_ms)
            
            return result
        return wrapper
    return decorator

@log_performance(threshold_ms=500)
def slow_calculation():
    time.sleep(1)  # Will trigger warning
```

### Conditional Logging

```python
# Python
class DataProcessor:
    def __init__(self, debug_mode=False):
        self._debug_mode = debug_mode
    
    def process(self, data):
        if self._debug_mode:
            log.debug("Processing data", size=len(data))
        
        result = self._transform(data)
        
        if self._debug_mode:
            log.debug("Processing complete", result_size=len(result))
        
        return result
```

## Performance Optimization

### Lazy Message Evaluation

```python
# Python - Expensive operation only runs if logging level allows
log.debug("Complex data: %s", lambda: expensive_serialization(data))

# Context manager for expensive operations
with log.debug_context("Processing batch"):
    for item in large_batch:
        process_item(item)  # Only logs if DEBUG enabled
```

### Async Logging (Custom Implementation)

```python
# Python
import asyncio
import queue
import threading

class AsyncLogger(Logger):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.log_queue = queue.Queue()
        self.worker_thread = threading.Thread(target=self._worker)
        self.worker_thread.daemon = True
        self.worker_thread.start()
    
    def _log(self, level, message, **kwargs):
        if self._should_log(level):
            entry = self.context.build_log_entry(level, message, **kwargs)
            self.log_queue.put(entry)
    
    def _worker(self):
        while True:
            try:
                entry = self.log_queue.get(timeout=1)
                for handler in self.handlers:
                    handler.handle(entry)
            except queue.Empty:
                continue
```

## Environment-Specific Configs

### Docker/Container Setup

```yaml
# .log-config.docker.yaml
output:
  handlers:
    - type: console
      level: inherit
      # No file logging in containers - use log aggregation
      
behavior:
  silent_mode:
    env_var: "DISABLE_LOGGING"  # Custom env var
    
context:
  auto_inject: ["timestamp", "level", "caller_info"]
  custom_fields:
    service: "api-service"
    version: "1.0.0"
    pod_name: "${POD_NAME}"  # From environment
```

### CI/CD Pipeline Config

```yaml
# .log-config.ci.yaml
levels:
  default: "ERROR"  # Quiet during tests

output:
  handlers:
    - type: console
      level: "ERROR"
    - type: file
      enabled: true
      level: "DEBUG"
      path: ./test-logs/ci.log  # For debugging failures
```

## Error Handling & Fallbacks

### Custom Error Recovery

```python
# Python
class RobustFileHandler(FileHandler):
    def __init__(self, config, global_level):
        super().__init__(config, global_level)
        self.fallback_paths = [
            self.path,
            './logs/fallback.log',
            './app.log',
            '/tmp/app.log'
        ]
    
    def handle(self, entry):
        for path in self.fallback_paths:
            try:
                self.path = path
                super().handle(entry)
                return
            except Exception:
                continue
        
        # Final fallback to console
        sys.stderr.write(f"LOGGING_FAILED: {entry['message']}\n")
```

### Network Logger with Retry

```python
# Python
import requests
import time

class HTTPLogHandler(LogHandler):
    def __init__(self, config, global_level):
        super().__init__(config, global_level)
        self.endpoint = config['endpoint']
        self.max_retries = config.get('max_retries', 3)
        self.timeout = config.get('timeout', 5)
    
    def handle(self, entry):
        if not self.should_handle(entry.get('level', 'INFO')):
            return
        
        for attempt in range(self.max_retries):
            try:
                response = requests.post(
                    self.endpoint,
                    json=entry,
                    timeout=self.timeout
                )
                if response.status_code == 200:
                    return
            except Exception:
                if attempt == self.max_retries - 1:
                    # Final fallback
                    sys.stderr.write(f"HTTP_LOG_FAILED: {entry['message']}\n")
                else:
                    time.sleep(2 ** attempt)  # Exponential backoff
```

## Custom Handlers

### Database Logger

```python
# Python
import sqlite3

class SQLiteHandler(LogHandler):
    def __init__(self, config, global_level):
        super().__init__(config, global_level)
        self.db_path = config.get('db_path', './logs.db')
        self._init_db()
    
    def _init_db(self):
        conn = sqlite3.connect(self.db_path)
        conn.execute('''
            CREATE TABLE IF NOT EXISTS logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT,
                level TEXT,
                message TEXT,
                caller_function TEXT,
                caller_line INTEGER,
                metadata TEXT
            )
        ''')
        conn.close()
    
    def handle(self, entry):
        if not self.should_handle(entry.get('level', 'INFO')):
            return
        
        conn = sqlite3.connect(self.db_path)
        caller = entry.get('caller', {})
        
        conn.execute('''
            INSERT INTO logs (timestamp, level, message, caller_function, caller_line, metadata)
            VALUES (?, ?, ?, ?, ?, ?)
        ''', (
            entry.get('timestamp'),
            entry.get('level'),
            entry.get('message'), 
            caller.get('function'),
            caller.get('line'),
            json.dumps({k: v for k, v in entry.items() 
                       if k not in ['timestamp', 'level', 'message', 'caller']})
        ))
        conn.commit()
        conn.close()
```

### Slack/Discord Notifications

```python
# Python
class SlackHandler(LogHandler):
    def __init__(self, config, global_level):
        super().__init__(config, global_level)
        self.webhook_url = config['webhook_url']
        self.min_level = LogLevel.ERROR  # Only send errors/fatals
    
    def handle(self, entry):
        if not self.should_handle(entry.get('level', 'INFO')):
            return
        
        level = entry.get('level')
        if LogLevel.from_string(level) < LogLevel.ERROR:
            return  # Only send critical messages
        
        color = '#ff0000' if level == 'FATAL' else '#ffa500'  # Red/Orange
        caller = entry.get('caller', {})
        
        payload = {
            "attachments": [{
                "color": color,
                "title": f"{level}: {entry.get('message')}",
                "fields": [
                    {"title": "Function", "value": caller.get('function', 'unknown'), "short": True},
                    {"title": "Line", "value": str(caller.get('line', 0)), "short": True},
                    {"title": "Time", "value": entry.get('timestamp'), "short": True}
                ]
            }]
        }
        
        try:
            requests.post(self.webhook_url, json=payload, timeout=5)
        except Exception:
            pass  # Don't let notification failures break the app
```

### Metrics Handler (Prometheus/StatsD)

```python
# Python
class MetricsHandler(LogHandler):
    def __init__(self, config, global_level):
        super().__init__(config, global_level)
        self.statsd_client = statsd.StatsClient(
            host=config.get('statsd_host', 'localhost'),
            port=config.get('statsd_port', 8125)
        )
    
    def handle(self, entry):
        if not self.should_handle(entry.get('level', 'INFO')):
            return
        
        level = entry.get('level', 'INFO').lower()
        caller = entry.get('caller', {})
        function_name = caller.get('function', 'unknown')
        
        # Increment counters
        self.statsd_client.incr(f'logs.{level}')
        self.statsd_client.incr(f'logs.by_function.{function_name}')
        
        # Track error rates
        if level in ['error', 'fatal']:
            self.statsd_client.incr('logs.errors')
```

## Complex Scenarios

### Multi-Service Correlation

```python
# Python - Service A
class ServiceA(BaseService):
    def process_request(self, correlation_id=None):
        if not correlation_id:
            correlation_id = str(uuid.uuid4())[:8]
        
        # Add correlation ID to all logs in this context
        with log.context(correlation_id=correlation_id):
            self.call_service_b(correlation_id)
            return self.finalize_processing()
    
    def call_service_b(self, correlation_id):
        response = requests.post('/service-b/process', 
                               headers={'X-Correlation-ID': correlation_id})
        return response.json()

# Python - Service B
class ServiceB(BaseService):
    def process(self, request):
        correlation_id = request.headers.get('X-Correlation-ID')
        
        with log.context(correlation_id=correlation_id):
            return self.do_processing()
```

### Dynamic Log Level Control

```python
# Python - Runtime level adjustment
class AdaptiveLogger:
    def __init__(self):
        self.error_count = 0
        self.error_threshold = 10
        self.elevated_until = None
    
    def log_with_adaptation(self, level, message, **kwargs):
        # Temporarily elevate logging during error spikes
        if level == 'ERROR':
            self.error_count += 1
            if self.error_count >= self.error_threshold:
                log.set_level('DEBUG')  # More verbose during problems
                self.elevated_until = time.time() + 300  # 5 minutes
        
        # Reset to normal after quiet period
        if self.elevated_until and time.time() > self.elevated_until:
            log.set_level('INFO')
            self.error_count = 0
            self.elevated_until = None
        
        getattr(log, level.lower())(message, **kwargs)
```

### A/B Testing Logger

```python
# Python
class ExperimentLogger:
    def __init__(self, experiment_id, variant):
        self.experiment_id = experiment_id
        self.variant = variant
    
    def log_event(self, event_name, **data):
        log.info(f"Experiment event: {event_name}",
                experiment_id=self.experiment_id,
                variant=self.variant,
                event=event_name,
                **data)
    
    def log_conversion(self, conversion_type, value=None):
        self.log_event('conversion', 
                      conversion_type=conversion_type,
                      value=value,
                      timestamp=datetime.utcnow().isoformat())

# Usage
experiment = ExperimentLogger('checkout_flow_v2', 'variant_a')
experiment.log_event('page_view', page='checkout')
experiment.log_conversion('purchase', value=99.99)
```

### Circuit Breaker with Logging

```python
# Python
class LoggedCircuitBreaker:
    def __init__(self, name, failure_threshold=5, recovery_timeout=60):
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout
        self.failure_count = 0
        self.last_failure_time = None
        self.state = 'CLOSED'  # CLOSED, OPEN, HALF_OPEN
    
    def call(self, func, *args, **kwargs):
        if self.state == 'OPEN':
            if time.time() - self.last_failure_time > self.recovery_timeout:
                self.state = 'HALF_OPEN'
                log.info(f"Circuit breaker {self.name} entering HALF_OPEN state")
            else:
                log.warn(f"Circuit breaker {self.name} is OPEN, rejecting call")
                raise Exception(f"Circuit breaker {self.name} is OPEN")
        
        try:
            result = func(*args, **kwargs)
            
            if self.state == 'HALF_OPEN':
                self.state = 'CLOSED'
                self.failure_count = 0
                log.info(f"Circuit breaker {self.name} recovered, state: CLOSED")
            
            return result
            
        except Exception as e:
            self.failure_count += 1
            self.last_failure_time = time.time()
            
            log.error(f"Circuit breaker {self.name} failure",
                     failure_count=self.failure_count,
                     error=str(e))
            
            if self.failure_count >= self.failure_threshold:
                self.state = 'OPEN'
                log.error(f"Circuit breaker {self.name} opened due to failures")
            
            raise
```

## Testing & Debugging

### Test Environment Configuration

```yaml
# .log-config.test.yaml
levels:
  default: "FATAL"  # Minimal logging during tests

output:
  handlers:
    - type: console
      enabled: false  # No console output during tests
    - type: file
      enabled: true
      level: "DEBUG"
      path: ./test-logs/test-run.log
      rotation:
        enabled: false  # Single file per test run

behavior:
  error_handling:
    fail_silently: false  # Let test failures surface
```

### Log Capture for Testing

```python
# Python
import io
import sys
from contextlib import contextmanager

@contextmanager
def capture_logs():
    """Capture log output for testing"""
    old_stdout = sys.stdout
    old_stderr = sys.stderr
    
    stdout_capture = io.StringIO()
    stderr_capture = io.StringIO()
    
    sys.stdout = stdout_capture
    sys.stderr = stderr_capture
    
    try:
        yield stdout_capture, stderr_capture
    finally:
        sys.stdout = old_stdout
        sys.stderr = old_stderr

# Test usage
def test_logging():
    with capture_logs() as (stdout, stderr):
        log.info("Test message")
        log.error("Test error")
    
    stdout_content = stdout.getvalue()
    stderr_content = stderr.getvalue()
    
    assert "Test message" in stdout_content
    assert "Test error" in stderr_content
```

### Performance Testing

```python
# Python
def benchmark_logging():
    import time
    
    # Test with different configurations
    configs = [
        {'handlers': [{'type': 'console', 'enabled': True}]},
        {'handlers': [{'type': 'file', 'enabled': True, 'path': './bench.log'}]},
        {'handlers': []}  # No handlers
    ]
    
    for config in configs:
        # Reconfigure logger
        log.config.update(config)
        log._setup_handlers()
        
        # Benchmark
        start_time = time.time()
        for i in range(10000):
            log.info(f"Benchmark message {i}", iteration=i, timestamp=time.time())
        
        duration = time.time() - start_time
        print(f"Config {config}: {duration:.3f}s for 10k messages")
```

## Production Monitoring

### Health Check Integration

```python
# Python
class LoggerHealthCheck:
    def __init__(self, logger_instance):
        self.logger = logger_instance
        self.last_log_time = time.time()
        self.error_count = 0
    
    def health_status(self):
        status = {
            'status': 'healthy',
            'last_log_time': self.last_log_time,
            'handlers_active': len([h for h in self.logger.handlers if h.enabled]),
            'recent_errors': self.error_count
        }
        
        # Check if logging has been silent too long
        if time.time() - self.last_log_time > 300:  # 5 minutes
            status['status'] = 'warning'
            status['message'] = 'No recent log activity'
        
        # Check error rate
        if self.error_count > 100:  # Last period
            status['status'] = 'error'
            status['message'] = 'High error rate detected'
        
        return status

# Usage in health endpoint
@app.route('/health')
def health_check():
    logger_health = LoggerHealthCheck(log)
    return jsonify(logger_health.health_status())
```

### Log Analysis Integration

```python
# Python
class LogAnalyzer:
    def __init__(self, log_file_path):
        self.log_file_path = log_file_path
    
    def analyze_recent_logs(self, minutes=60):
        """Analyze logs from the last N minutes"""
        cutoff_time = datetime.now() - timedelta(minutes=minutes)
        
        stats = {
            'total_logs': 0,
            'by_level': {},
            'top_functions': {},
            'error_rate': 0
        }
        
        with open(self.log_file_path, 'r') as f:
            for line in f:
                try:
                    # Parse log line (assumes our format)
                    if line.startswith('['):
                        parts = line.split(']')
                        level = parts[0][1:]
                        timestamp_str = parts[1][1:]
                        function = parts[2][1:] if len(parts) > 2 else 'unknown'
                        
                        log_time = datetime.fromisoformat(timestamp_str.split()[0])
                        if log_time < cutoff_time:
                            continue
                        
                        stats['total_logs'] += 1
                        stats['by_level'][level] = stats['by_level'].get(level, 0) + 1
                        stats['top_functions'][function] = stats['top_functions'].get(function, 0) + 1
                        
                except Exception:
                    continue  # Skip malformed lines
        
        # Calculate error rate
        error_count = stats['by_level'].get('ERROR', 0) + stats['by_level'].get('FATAL', 0)
        stats['error_rate'] = (error_count / max(stats['total_logs'], 1)) * 100
        
        return stats

# Usage in monitoring dashboard
analyzer = LogAnalyzer('./logs/app.log')
recent_stats = analyzer.analyze_recent_logs(minutes=60)
print(f"Error rate: {recent_stats['error_rate']:.2f}%")
```

---

This advanced guide covers enterprise-level logging scenarios, custom implementations, and production monitoring. The logger system is designed to scale from simple applications to complex distributed systems while maintaining performance and reliability.

For more specific use cases or custom implementations, refer to the source code comments and extend the base classes as needed.