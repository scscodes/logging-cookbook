# Logger - Basic Usage Guide

A highly adaptable, zero-touch logging solution for Python and TypeScript with automatic instrumentation, file rotation, and framework middleware.

## Quick Start

### Installation & Setup

**1. Add to your project:**
```bash
# Copy logger files to your project
cp -r logger/ your-project/
```

**2. Basic usage (works immediately):**

```python
# Python
from logger import log

log.info("Application started")
log.error("Something went wrong", error_code=500)
```

```typescript
// TypeScript
import { log } from './logger';

log.info('Application started');
log.error('Something went wrong', { error_code: 500 });
```

**Output:**
```
[INFO][10:30:15 EST][main][42] Application started
[ERROR][10:30:16 EST][handle_request][89] Something went wrong error_code=500
```

## Zero-Touch Auto-Logging

**Inherit from base classes for automatic method logging:**

```python
# Python
class UserService(BaseService):  # Auto-logged
    def get_user(self, user_id):  # Automatically wrapped
        return database.find(user_id)
    
    def delete_user(self, user_id):  # Automatically wrapped
        database.delete(user_id)
```

```typescript
// TypeScript
class UserService extends BaseService {  // Auto-logged
    getUser(userId: string) {  // Automatically wrapped
        return database.find(userId);
    }
    
    deleteUser(userId: string) {  // Automatically wrapped
        database.delete(userId);
    }
}
```

**Output:**
```
[DEBUG][10:30:15 EST][UserService.get_user][25] Entering UserService.get_user
[DEBUG][10:30:15 EST][UserService.get_user][28] Exiting UserService.get_user
```

## Silence Control

**Disable logging when needed:**

```python
# Python - Class level
class BatchProcessor(BaseService):
    _silent = True  # No logging for this class

# Instance level
processor = BatchProcessor(silent=True)

# Runtime
log.set_silent(True)

# CLI
python app.py --silent
```

```typescript
// TypeScript - Class level
class BatchProcessor extends BaseService {
    private _silent = true;  // No logging for this class
}

// Runtime
log.setSilent(true);

// CLI
node app.js --silent
```

## Configuration

**Create `.log-config.yaml` in your project root:**

```yaml
# Basic configuration
levels:
  default: "INFO"  # DEBUG, INFO, WARN, ERROR, FATAL

output:
  handlers:
    - type: console
      enabled: true
      level: inherit  # Use global level
    
    - type: file
      enabled: true
      level: inherit
      path: ./logs/app.log
      rotation:
        enabled: true
        max_size_mb: 10
        max_files: 5
        rotation_time: daily
```

## Framework Integration

**Add to your web application:**

```python
# Flask
from logger.middleware import create_flask_middleware
create_flask_middleware(app)

# Django - settings.py
MIDDLEWARE = ['logger.middleware.DjangoLoggingMiddleware']

# FastAPI
from logger.middleware import create_fastapi_middleware
app.add_middleware(create_fastapi_middleware())
```

```typescript
// Express
import { createExpressMiddleware } from './logger/middleware';
app.use(createExpressMiddleware());

// NestJS
import { createNestInterceptor } from './logger/middleware';
app.useGlobalInterceptors(createNestInterceptor());
```

**Request logging output:**
```
[INFO][10:30:15 EST][middleware][42] Request started: POST /api/users request_id="a7b3c9d2"
[INFO][10:30:16 EST][middleware][67] Request completed: POST /api/users - 201 duration_ms=856
```

## Common Patterns

### 1. Basic Logging
```python
log.debug("Debugging info")
log.info("Normal operation") 
log.warn("Warning message")
log.error("Error occurred", error=str(e))
log.fatal("Critical failure")
```

### 2. Structured Data
```python
log.info("User login", user_id=12345, ip="192.168.1.1", success=True)
# Output: [INFO][...] User login user_id=12345 ip="192.168.1.1" success=True
```

### 3. Context Managers
```python
# Python
with log.silence():
    noisy_function()  # Won't log

# Manual request tracking
with RequestTracker('POST', '/api/process') as ctx:
    ctx.user_id = '12345'
    process_data()
```

### 4. Decorators
```python
@log.track  # Logs entry/exit
def calculate_metrics():
    return complex_calculation()

@log.audit(include_args=True)  # Audit trail
def delete_user(user_id):
    database.delete(user_id)
```

## File Rotation

**Automatic log rotation keeps disk usage controlled:**

- **Size-based**: Rotates when file exceeds specified size
- **Time-based**: Rotates hourly/daily/weekly/monthly
- **Retention**: Automatically removes old files
- **Naming**: `app_20250805.log`, `app_20250804.log`

## CLI Options

**Override settings at runtime:**

```bash
# Silent mode
python app.py --silent
node app.js --silent

# Log level
python app.py --log-level=DEBUG
node app.js --log-level=ERROR

# Environment variables
LOG_SILENT=true python app.py
LOG_LEVEL=DEBUG node app.js
```

## Next Steps

- See **Advanced Usage Guide** for complex scenarios
- Check **Configuration Reference** for all options
- Review **Framework Integration** for specific setups
- Explore **Pattern Matching** for custom auto-instrumentation

---

**That's it!** The logger works out of the box with sensible defaults, and scales up to complex enterprise logging needs.
