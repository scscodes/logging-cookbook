# Logger - Configuration Reference

Complete reference for all configuration options in `.log-config.yaml`.

## Configuration File Structure

```yaml
logger:
  name: "app-logger"
  version: "1.0"

levels:
  default: "INFO"
  runtime_override: true
  hierarchy: ["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"]

output:
  handlers:
    - type: "console"
      enabled: true
      level: "inherit"
      format: "structured"
    - type: "file"
      enabled: false
      level: "inherit" 
      format: "structured"
      path: "./logs/app.log"
      rotation:
        enabled: false
        max_size_mb: 10
        max_files: 5
        rotation_time: "daily"

  formats:
    structured:
      timestamp: "short"
      timezone: "local"
      include_caller: true
      include_stack: false

context:
  auto_inject: ["timestamp", "level", "caller_info"]
  custom_fields: {}

behavior:
  silent_mode:
    env_var: "LOG_SILENT"
    cli_flag: "--silent"
  error_handling:
    fail_silently: true
    fallback_to_console: true
  performance:
    async_mode: false
    buffer_size: 1000
    lazy_evaluation: true

auto_instrument:
  patterns: ["Base*", "*Handler", "*Service", "LoggedClass"]
  regex_patterns: ["^(Base|Abstract).*", ".*Controller$"]
  method_patterns: [".*"]

silence_control:
  class_attribute: "_silent"
  init_parameter: "silent"
  cli_override: "--silent"
  env_override: "LOG_SILENT"
```

## Section Descriptions

### `logger`
**Basic logger metadata**
- `name`: Logger instance name (string)
- `version`: Configuration version for compatibility (string)

### `levels`
**Log level configuration**
- `default`: Global minimum log level (string)
  - Values: `"TRACE"`, `"DEBUG"`, `"INFO"`, `"WARN"`, `"ERROR"`, `"FATAL"`
- `runtime_override`: Allow runtime level changes (boolean)
- `hierarchy`: Custom level hierarchy (array of strings)

### `output.handlers[]`
**Output handler configuration array**

#### Console Handler
```yaml
- type: "console"
  enabled: true              # Enable/disable handler
  level: "inherit"           # "inherit" or specific level
  format: "structured"       # Format type
```

#### File Handler
```yaml
- type: "file"
  enabled: false
  level: "inherit"
  format: "structured"
  path: "./logs/app.log"     # File path (supports variables)
  rotation:
    enabled: false           # Enable log rotation
    max_size_mb: 10         # Size threshold for rotation (MB)
    max_files: 5            # Maximum rotated files to keep
    rotation_time: "daily"   # Time-based rotation
```

**Rotation Time Options:**
- `"hourly"`: Rotate every hour
- `"daily"`: Rotate every day at midnight
- `"weekly"`: Rotate every week
- `"monthly"`: Rotate every month

### `output.formats`
**Log format configuration**

#### Structured Format
```yaml
structured:
  timestamp: "short"         # Timestamp format
  timezone: "local"          # Timezone setting
  include_caller: true       # Include function/line info
  include_stack: false       # Include stack trace
```

**Timestamp Options:**
- `"short"`: `10:30:15`
- `"iso8601"`: `2025-08-05T10:30:15.123Z`
- `"none"`: No timestamp

**Timezone Options:**
- `"local"`: System local timezone
- `"UTC"`: UTC timezone
- Specific timezone: `"America/New_York"`, `"Europe/London"`

### `context`
**Contextual information configuration**
- `auto_inject`: Automatically injected fields (array)
  - `"timestamp"`: Log timestamp
  - `"level"`: Log level
  - `"caller_info"`: Function and line information
- `custom_fields`: Static fields added to all logs (object)

Example:
```yaml
context:
  auto_inject: ["timestamp", "level", "caller_info"]
  custom_fields:
    service: "api-service"
    version: "1.2.3"
    environment: "production"
```

### `behavior`
**Runtime behavior configuration**

#### Silent Mode
```yaml
silent_mode:
  env_var: "LOG_SILENT"     # Environment variable name
  cli_flag: "--silent"      # CLI flag
```

#### Error Handling
```yaml
error_handling:
  fail_silently: true       # Don't throw on logger errors
  fallback_to_console: true # Use console if other handlers fail
```

#### Performance
```yaml
performance:
  async_mode: false         # Asynchronous logging (future)
  buffer_size: 1000        # Buffer size for batching
  lazy_evaluation: true    # Lazy message evaluation
```

### `auto_instrument`
**Automatic instrumentation patterns**
- `patterns`: Wildcard patterns for class names (array)
- `regex_patterns`: Regex patterns for class names (array)
- `method_patterns`: Patterns for method names (array)

Example:
```yaml
auto_instrument:
  patterns:
    - "Base*"              # BaseService, BaseController
    - "*Handler"           # EventHandler, RequestHandler
    - "*Manager"           # UserManager, DataManager
  regex_patterns:
    - "^API.*Service$"     # APIUserService, APIPaymentService
    - ".*Controller$"      # UserController, PaymentController
  method_patterns:
    - "^process_.*"        # process_payment, process_order
    - "handle_.*"          # handle_request, handle_error
```

### `silence_control`
**Silence mechanism configuration**
- `class_attribute`: Class attribute name for silence control
- `init_parameter`: Constructor parameter name for silence
- `cli_override`: CLI flag for global silence
- `env_override`: Environment variable for global silence

## Environment-Specific Configurations

### File Naming Convention
- `.log-config.yaml` - Default/base config
- `.log-config.dev.yaml` - Development environment
- `.log-config.test.yaml` - Test environment  
- `.log-config.prod.yaml` - Production environment

### Environment Detection
The logger automatically detects environment from:
1. `NODE_ENV` environment variable
2. `ENVIRONMENT` environment variable
3. `ENV` environment variable
4. Defaults to `development`

Environment normalization:
- `dev`, `development` → `dev`
- `test`, `testing` → `test`
- `prod`, `production` → `prod`

## CLI Overrides

### Supported Flags
- `--silent`: Enable silent mode globally
- `--log-level=LEVEL`: Override global log level
- `--log-level LEVEL`: Override global log level (space-separated)

Example:
```bash
python app.py --silent --log-level=DEBUG
node app.js --log-level ERROR
```

## Environment Variable Overrides

### Standard Variables
- `LOG_SILENT`: Enable silent mode (`true`, `1`, `yes`)
- `LOG_LEVEL`: Override global log level (`DEBUG`, `INFO`, etc.)

### Custom Variables
Configure custom environment variables in the config:
```yaml
behavior:
  silent_mode:
    env_var: "CUSTOM_SILENT_VAR"
```

## Configuration Validation

### Required Fields
All configuration fields have sensible defaults. No fields are strictly required.

### Validation Rules
- Log levels must be from the defined hierarchy
- File paths must be writable
- Rotation settings must be positive numbers
- Handler types must be supported (`console`, `file`)

### Error Handling
- Invalid configurations fall back to defaults
- Warnings are logged during initialization
- Configuration errors never prevent application startup

## Dynamic Configuration

### Runtime Updates
```python
# Python
from logger.config import reload_config
from logger.factory import LoggerFactory

# Modify config file, then:
LoggerFactory.reload_config()
```

```typescript
// TypeScript
import { LoggerFactory } from './logger/factory';

// Modify config file, then:
LoggerFactory.reloadConfig();
```

### Programmatic Changes
```python
# Python
config = get_config()
config['levels']['default'] = 'DEBUG'
config['output']['handlers'][0]['enabled'] = False
LoggerFactory.reload_config()
```

## Best Practices

### Development Configuration
```yaml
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

### Production Configuration
```yaml
levels:
  default: "WARN"
output:
  handlers:
    - type: console
      level: "ERROR"      # Only errors to console
    - type: file
      enabled: true
      level: "WARN"       # Warnings+ to file
      path: /var/log/app/production.log
      rotation:
        enabled: true
        max_size_mb: 100
        max_files: 30
        rotation_time: daily
```

### Container/Docker Configuration
```yaml
output:
  handlers:
    - type: console
      level: inherit
      # No file handlers - use container log aggregation

context:
  custom_fields:
    container_id: "${HOSTNAME}"
    service: "${SERVICE_NAME}"
```

This reference covers all available configuration options. For specific use cases and examples, see the Basic Usage Guide and Advanced Usage Guide.
