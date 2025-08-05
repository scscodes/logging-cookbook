// ===================================================================
// LOGGER CONFIG LOADER
// ===================================================================
// Purpose: Loads and manages logger configuration from YAML files
// Dependencies: fs, path, js-yaml
// 
// Key Features:
// - Searches for .log-config.yaml in multiple locations
// - Environment-specific config support (dev/test/prod)
// - CLI and environment variable overrides (--silent, --log-level)
// - Graceful fallback to defaults on errors
// - TypeScript interfaces for type safety
//
// Usage:
//   import { getConfig, reloadConfig, LoggerConfig } from './config';
//   const config = getConfig();  // Load config once
//   const config = reloadConfig();  // Force reload
//
// Config Search Order:
//   1. .log-config.{env}.yaml
//   2. .log-config.yaml
//   3. config/log-config.{env}.yaml
//   4. config/log-config.yaml
//   5. .config/log-config.{env}.yaml
//   6. .config/log-config.yaml
//   7. Built-in defaults
// ===================================================================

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
//   import { log, Logger, LoggerFactory } from './factory';
//   log.info('Message');  // Global logger instance
//   const logger = LoggerFactory.getLogger('custom');  // Named logger
// ===================================================================

// ===================================================================
// AUTO-INSTRUMENTATION SYSTEM
// ===================================================================
// Purpose: Automatic method decoration for zero-touch logging
// Dependencies: None (pure TypeScript/JavaScript)
//
// Key Components:
// - PatternMatcher: Wildcard and regex matching for class names
// - MethodWrapper: Function wrapping with entry/exit/exception logging
// - Base classes: LoggedClass, BaseService, BaseController, BaseHandler
// - Decorators: @autoInstrument, @logged, @track, @audit
//
// Pattern Matching:
// - Wildcard: Base*, *Handler, *Service
// - Regex: ^(Base|Abstract).*, .*Controller$
// - Method patterns: .* (all methods by default)
//
// Silence Control:
// - CLI flags: --silent (auto-detected in constructor)
// - Environment: LOG_SILENT=true
// - Class property: private _silent = true
// - Constructor parameter: new MyClass(silent: true)
//
// Usage:
//   class UserService extends BaseService {  // Auto-logged
//       getUser() { }  // Auto-wrapped
//   }
//   
//   @logged
//   class CustomClass {  // Manual instrumentation
//       method() { }
//   }
//
//   // Proxy-based wrapping for maximum compatibility
//   const wrapped = createLoggedProxy(instance);
// ===================================================================

// ===================================================================
// MIDDLEWARE IMPLEMENTATIONS
// ===================================================================
// Purpose: HTTP request/response logging for Node.js frameworks
// Dependencies: Express types (optional)
//
// Supported Frameworks:
// - Express: ExpressLoggingMiddleware
// - NestJS: NestJSLoggingInterceptor
// - Next.js: NextJSLoggingMiddleware
// - Koa: KoaLoggingMiddleware
// - WebSocket: WebSocketLoggingMiddleware
// - Generic HTTP: HTTPServerLoggingMiddleware
//
// Features:
// - Request correlation IDs (8-character random)
// - Performance tracking (Date.now() based)
// - Client IP extraction (X-Forwarded-For aware)
// - Error/exception capture
// - WebSocket connection/message logging
// - Path filtering (health checks, metrics)
//
// Request Context Interface:
// - requestId: string
// - startTime: number (timestamp)
// - method, path, userAgent, ipAddress
// - metadata: Record<string, any>
//
// Usage:
//   // Express
//   import { createExpressMiddleware } from './middleware';
//   app.use(createExpressMiddleware());
//   
//   // Manual tracking
//   const tracker = new RequestTracker('POST', '/api/endpoint');
//   await tracker.track(() => processRequest());
// ===================================================================