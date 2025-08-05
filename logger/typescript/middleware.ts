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
//   import { createExpressMiddleware } from './logger/middleware';
//   app.use(createExpressMiddleware());
//   
//   // Manual tracking
//   import { RequestTracker } from './logger/middleware';
//   const tracker = new RequestTracker('POST', '/api/endpoint');
//   await tracker.track(() => processRequest());
// ===================================================================

import { Request, Response, NextFunction } from 'express';
import { getConfig } from './config';
import { log } from './factory';

interface RequestContext {
    requestId: string;
    startTime: number;
    method?: string;
    path?: string;
    userAgent?: string;
    ipAddress?: string;
    userId?: string;
    metadata: Record<string, any>;
}

class RequestContextManager {
    static createContext(requestId?: string): RequestContext {
        return {
            requestId: requestId || Math.random().toString(36).substr(2, 8),
            startTime: Date.now(),
            metadata: {}
        };
    }

    static toLogData(context: RequestContext): Record<string, any> {
        return {
            request_id: context.requestId,
            method: context.method,
            path: context.path,
            user_agent: context.userAgent,
            ip_address: context.ipAddress,
            user_id: context.userId,
            duration_ms: Date.now() - context.startTime,
            ...context.metadata
        };
    }
}

abstract class BaseMiddleware {
    protected config: any;
    protected silent: boolean;

    constructor(silent: boolean = false) {
        this.config = getConfig();
        this.silent = silent || this.config._runtime_silent || false;
    }

    protected shouldLogRequest(context: RequestContext): boolean {
        if (this.silent) return false;

        // Skip health checks and similar
        const skipPaths = ['/health', '/ping', '/status', '/metrics'];
        if (context.path && skipPaths.some(path => context.path!.startsWith(path))) {
            return false;
        }

        return true;
    }

    protected logRequestStart(context: RequestContext): void {
        if (!this.shouldLogRequest(context)) return;

        log.info(
            `Request started: ${context.method} ${context.path}`,
            RequestContextManager.toLogData(context)
        );
    }

    protected logRequestEnd(context: RequestContext, statusCode: number = 200, error?: string): void {
        if (!this.shouldLogRequest(context)) return;

        const logData = RequestContextManager.toLogData(context);
        logData.status_code = statusCode;

        if (error) {
            logData.error = error;
            log.error(
                `Request failed: ${context.method} ${context.path} - ${statusCode}`,
                logData
            );
        } else {
            const level = statusCode >= 400 ? 'warn' : 'info';
            (log as any)[level](
                `Request completed: ${context.method} ${context.path} - ${statusCode}`,
                logData
            );
        }
    }
}

// Express Middleware
export class ExpressLoggingMiddleware extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    middleware() {
        return (req: Request & { logContext?: RequestContext }, res: Response, next: NextFunction) => {
            const context = RequestContextManager.createContext();
            context.method = req.method;
            context.path = req.path;
            context.userAgent = req.get('User-Agent');
            context.ipAddress = this.getClientIp(req);

            // Attach to request for access in routes
            req.logContext = context;

            this.logRequestStart(context);

            // Override res.end to capture response
            const originalEnd = res.end;
            res.end = function(this: Response, ...args: any[]) {
                self.logRequestEnd(context, res.statusCode);
                return originalEnd.apply(this, args);
            };

            const self = this;

            // Handle errors
            const originalNext = next;
            next = function(error?: any) {
                if (error) {
                    self.logRequestEnd(context, 500, error.message || String(error));
                }
                return originalNext(error);
            };

            next();
        };
    }

    private getClientIp(req: Request): string | undefined {
        const forwarded = req.get('X-Forwarded-For');
        if (forwarded) {
            return forwarded.split(',')[0].trim();
        }
        return req.ip || req.connection.remoteAddress;
    }
}

// NestJS Interceptor
export class NestJSLoggingInterceptor extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    intercept(context: any, next: any): any {
        const request = context.switchToHttp().getRequest();
        const response = context.switchToHttp().getResponse();

        const logContext = RequestContextManager.createContext();
        logContext.method = request.method;
        logContext.path = request.url;
        logContext.userAgent = request.get('User-Agent');
        logContext.ipAddress = this.getClientIp(request);

        // Add to request
        request.logContext = logContext;

        this.logRequestStart(logContext);

        return next.handle().pipe(
            // RxJS operators would go here in a real NestJS implementation
            // For now, we'll use a simple approach
        );
    }

    private getClientIp(req: any): string | undefined {
        const forwarded = req.get('X-Forwarded-For');
        if (forwarded) {
            return forwarded.split(',')[0].trim();
        }
        return req.ip;
    }
}

// Next.js Middleware
export class NextJSLoggingMiddleware extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    middleware() {
        return async (req: any, res: any) => {
            const context = RequestContextManager.createContext();
            context.method = req.method;
            context.path = req.url;
            context.userAgent = req.headers['user-agent'];
            context.ipAddress = this.getClientIp(req);

            req.logContext = context;

            this.logRequestStart(context);

            // Wrap res.end
            const originalEnd = res.end;
            const self = this;
            
            res.end = function(...args: any[]) {
                self.logRequestEnd(context, res.statusCode);
                return originalEnd.apply(this, args);
            };

            return { req, res };
        };
    }

    private getClientIp(req: any): string | undefined {
        const forwarded = req.headers['x-forwarded-for'];
        if (forwarded) {
            return (Array.isArray(forwarded) ? forwarded[0] : forwarded).split(',')[0].trim();
        }
        return req.connection?.remoteAddress || req.socket?.remoteAddress;
    }
}

// Koa Middleware
export class KoaLoggingMiddleware extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    middleware() {
        return async (ctx: any, next: any) => {
            const context = RequestContextManager.createContext();
            context.method = ctx.method;
            context.path = ctx.path;
            context.userAgent = ctx.get('User-Agent');
            context.ipAddress = ctx.ip;

            ctx.logContext = context;

            this.logRequestStart(context);

            try {
                await next();
                this.logRequestEnd(context, ctx.status);
            } catch (error: any) {
                this.logRequestEnd(context, ctx.status || 500, error.message);
                throw error;
            }
        };
    }
}

// Generic HTTP Server Middleware
export class HTTPServerLoggingMiddleware extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    wrap(handler: Function) {
        return async (req: any, res: any, ...args: any[]) => {
            const context = RequestContextManager.createContext();
            context.method = req.method;
            context.path = req.url;
            context.userAgent = req.headers['user-agent'];
            context.ipAddress = req.connection?.remoteAddress;

            this.logRequestStart(context);

            try {
                const result = await handler(req, res, ...args);
                this.logRequestEnd(context, res.statusCode || 200);
                return result;
            } catch (error: any) {
                this.logRequestEnd(context, res.statusCode || 500, error.message);
                throw error;
            }
        };
    }
}

// Utility factory functions
export function createExpressMiddleware(silent: boolean = false) {
    return new ExpressLoggingMiddleware(silent).middleware();
}

export function createNestInterceptor(silent: boolean = false) {
    return new NestJSLoggingInterceptor(silent);
}

export function createNextMiddleware(silent: boolean = false) {
    return new NextJSLoggingMiddleware(silent).middleware();
}

export function createKoaMiddleware(silent: boolean = false) {
    return new KoaLoggingMiddleware(silent).middleware();
}

export function wrapHttpHandler(handler: Function, silent: boolean = false) {
    return new HTTPServerLoggingMiddleware(silent).wrap(handler);
}

// Manual request tracking context manager
export class RequestTracker extends BaseMiddleware {
    private context: RequestContext;

    constructor(method: string, path: string, options: Partial<RequestContext> = {}) {
        super();
        this.context = RequestContextManager.createContext();
        this.context.method = method;
        this.context.path = path;
        Object.assign(this.context, options);
    }

    start(): RequestContext {
        this.logRequestStart(this.context);
        return this.context;
    }

    end(statusCode: number = 200, error?: string): void {
        this.logRequestEnd(this.context, statusCode, error);
    }

    async track<T>(fn: () => Promise<T>): Promise<T> {
        this.start();
        try {
            const result = await fn();
            this.end(200);
            return result;
        } catch (error: any) {
            this.end(500, error.message);
            throw error;
        }
    }
}

// Function decorator for request tracking
export function trackRequest(method: string = 'FUNCTION', path?: string) {
    return function(target: any, propertyKey: string, descriptor: PropertyDescriptor) {
        const originalMethod = descriptor.value;
        const requestPath = path || `${target.constructor.name}.${propertyKey}`;

        descriptor.value = async function(...args: any[]) {
            const tracker = new RequestTracker(method, requestPath);
            
            tracker.context.metadata = {
                args_count: args.length,
                function_name: propertyKey,
                class_name: target.constructor.name
            };

            return tracker.track(() => originalMethod.apply(this, args));
        };

        return descriptor;
    };
}

// WebSocket logging support
export class WebSocketLoggingMiddleware extends BaseMiddleware {
    constructor(silent: boolean = false) {
        super(silent);
    }

    wrapSocket(socket: any) {
        const context = RequestContextManager.createContext();
        context.method = 'WEBSOCKET';
        context.path = socket.handshake?.url || '/ws';
        context.userAgent = socket.handshake?.headers['user-agent'];
        context.ipAddress = socket.handshake?.address;

        this.logRequestStart(context);

        // Log connection events
        socket.on('disconnect', (reason: string) => {
            context.metadata.disconnect_reason = reason;
            this.logRequestEnd(context, reason === 'client namespace disconnect' ? 200 : 500);
        });

        // Log message events
        const originalEmit = socket.emit;
        socket.emit = (...args: any[]) => {
            if (!this.silent) {
                log.debug('WebSocket message sent', {
                    request_id: context.requestId,
                    event: args[0],
                    data_size: JSON.stringify(args[1] || '').length
                });
            }
            return originalEmit.apply(socket, args);
        };

        return socket;
    }
}

export function createWebSocketMiddleware(silent: boolean = false) {
    return new WebSocketLoggingMiddleware(silent);
}
