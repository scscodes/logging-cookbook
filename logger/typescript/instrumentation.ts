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
//   import { BaseService, logged, createLoggedProxy } from './logger/instrumentation';
//   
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

import { getConfig, LoggerConfig } from './config';
import { log } from './factory';

interface InstrumentedMethod {
    _instrumented?: boolean;
}

class PatternMatcher {
    private patterns: string[];
    private regexPatterns: RegExp[];
    private methodPatterns: string[];

    constructor(config: LoggerConfig) {
        this.patterns = config.auto_instrument.patterns;
        this.methodPatterns = config.auto_instrument.method_patterns;
        
        // Compile regex patterns for efficiency
        this.regexPatterns = [];
        for (const pattern of config.auto_instrument.regex_patterns) {
            try {
                this.regexPatterns.push(new RegExp(pattern));
            } catch (error) {
                // Skip invalid regex patterns
            }
        }
    }

    matchesClass(className: string): boolean {
        // Check wildcard patterns
        for (const pattern of this.patterns) {
            if (this.wildcardMatch(className, pattern)) {
                return true;
            }
        }

        // Check regex patterns
        for (const regexPattern of this.regexPatterns) {
            if (regexPattern.test(className)) {
                return true;
            }
        }

        return false;
    }

    matchesMethod(methodName: string): boolean {
        for (const pattern of this.methodPatterns) {
            if (this.wildcardMatch(methodName, pattern)) {
                return true;
            }
        }
        return false;
    }

    private wildcardMatch(text: string, pattern: string): boolean {
        if (!pattern.includes('*')) {
            return text === pattern;
        }

        // Convert wildcard pattern to regex
        const regexPattern = pattern.replace(/\*/g, '.*');
        const fullPattern = `^${regexPattern}$`;

        try {
            return new RegExp(fullPattern).test(text);
        } catch (error) {
            return false;
        }
    }
}

class MethodWrapper {
    static wrapMethod(originalMethod: Function, className: string, methodName: string): Function {
        const wrappedMethod = function(this: any, ...args: any[]) {
            // Check if instance has _silent property
            const instanceSilent = this && typeof this._silent === 'boolean' ? this._silent : false;

            // Skip logging if instance is silent
            if (instanceSilent) {
                return originalMethod.apply(this, args);
            }

            // Log method entry
            const fullMethodName = `${className}.${methodName}`;
            log.debug(`Entering ${fullMethodName}`);

            try {
                const result = originalMethod.apply(this, args);

                // Handle async methods (Promises)
                if (result && typeof result.then === 'function') {
                    return result
                        .then((asyncResult: any) => {
                            log.debug(`Exiting ${fullMethodName}`);
                            return asyncResult;
                        })
                        .catch((error: any) => {
                            log.error(`Exception in ${fullMethodName}`, { error: error.message });
                            throw error;
                        });
                }

                log.debug(`Exiting ${fullMethodName}`);
                return result;

            } catch (error: any) {
                log.error(`Exception in ${fullMethodName}`, { error: error.message });
                throw error;
            }
        };

        // Preserve original method properties
        Object.defineProperty(wrappedMethod, 'name', { value: originalMethod.name });
        (wrappedMethod as any)._instrumented = true;

        return wrappedMethod;
    }
}

// Auto-instrumentation decorator factory
function autoInstrument<T extends { new(...args: any[]): {} }>(constructor: T): T {
    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);

    // Check if class should be instrumented
    if (!patternMatcher.matchesClass(constructor.name)) {
        return constructor;
    }

    // Instrument prototype methods
    const prototype = constructor.prototype;
    const propertyNames = Object.getOwnPropertyNames(prototype);

    for (const propertyName of propertyNames) {
        if (propertyName === 'constructor') continue;

        const descriptor = Object.getOwnPropertyDescriptor(prototype, propertyName);
        if (!descriptor || typeof descriptor.value !== 'function') continue;

        // Skip if method doesn't match patterns
        if (!patternMatcher.matchesMethod(propertyName)) continue;

        // Skip already instrumented methods
        if ((descriptor.value as InstrumentedMethod)._instrumented) continue;

        // Wrap the method
        const wrappedMethod = MethodWrapper.wrapMethod(
            descriptor.value,
            constructor.name,
            propertyName
        );

        Object.defineProperty(prototype, propertyName, {
            ...descriptor,
            value: wrappedMethod
        });
    }

    return constructor;
}

// Apply auto-instrumentation to classes at runtime
function instrumentClass(targetClass: any): void {
    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);

    if (!patternMatcher.matchesClass(targetClass.name)) {
        return;
    }

    const prototype = targetClass.prototype;
    const propertyNames = Object.getOwnPropertyNames(prototype);

    for (const propertyName of propertyNames) {
        if (propertyName === 'constructor') continue;

        const descriptor = Object.getOwnPropertyDescriptor(prototype, propertyName);
        if (!descriptor || typeof descriptor.value !== 'function') continue;

        if (!patternMatcher.matchesMethod(propertyName)) continue;
        if ((descriptor.value as InstrumentedMethod)._instrumented) continue;

        const wrappedMethod = MethodWrapper.wrapMethod(
            descriptor.value,
            targetClass.name,
            propertyName
        );

        Object.defineProperty(prototype, propertyName, {
            ...descriptor,
            value: wrappedMethod
        });
    }
}

// Base classes that get auto-instrumented
@autoInstrument
export class LoggedClass {
    protected _silent?: boolean;

    constructor() {
        // Auto-detect CLI silent flag in constructor
        if (process.argv.includes('--silent')) {
            this._silent = true;
        }
    }
}

@autoInstrument
export class BaseService extends LoggedClass {}

@autoInstrument  
export class BaseController extends LoggedClass {}

@autoInstrument
export class BaseHandler extends LoggedClass {}

// Manual instrumentation decorator
export function logged<T extends { new(...args: any[]): {} }>(constructor: T): T {
    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);

    // Force instrumentation regardless of name patterns
    const prototype = constructor.prototype;
    const propertyNames = Object.getOwnPropertyNames(prototype);

    for (const propertyName of propertyNames) {
        if (propertyName === 'constructor') continue;

        const descriptor = Object.getOwnPropertyDescriptor(prototype, propertyName);
        if (!descriptor || typeof descriptor.value !== 'function') continue;

        if (!patternMatcher.matchesMethod(propertyName)) continue;
        if ((descriptor.value as InstrumentedMethod)._instrumented) continue;

        const wrappedMethod = MethodWrapper.wrapMethod(
            descriptor.value,
            constructor.name,
            propertyName
        );

        Object.defineProperty(prototype, propertyName, {
            ...descriptor,
            value: wrappedMethod
        });
    }

    return constructor;
}

// Function to wrap existing instances
export function wrapInstance<T extends object>(instance: T, silent: boolean = false): T {
    if (silent) {
        (instance as any)._silent = true;
    }

    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);
    const className = instance.constructor.name;

    const propertyNames = Object.getOwnPropertyNames(Object.getPrototypeOf(instance));

    for (const propertyName of propertyNames) {
        if (propertyName === 'constructor') continue;

        const originalMethod = (instance as any)[propertyName];
        if (typeof originalMethod !== 'function') continue;

        if (!patternMatcher.matchesMethod(propertyName)) continue;
        if ((originalMethod as InstrumentedMethod)._instrumented) continue;

        const wrappedMethod = MethodWrapper.wrapMethod(
            originalMethod,
            className,
            propertyName
        );

        (instance as any)[propertyName] = wrappedMethod;
    }

    return instance;
}

// Auto-detect and instrument classes based on patterns
export function autoDetectAndInstrument(): void {
    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);

    // This would be called during application startup
    // to scan and instrument matching classes
    
    // Note: In a real implementation, you might use reflection
    // or module scanning to find classes matching patterns
}

// Proxy-based wrapper for maximum compatibility
export function createLoggedProxy<T extends object>(target: T): T {
    const config = getConfig();
    const patternMatcher = new PatternMatcher(config);
    const className = target.constructor.name;

    return new Proxy(target, {
        get(target, prop, receiver) {
            const value = Reflect.get(target, prop, receiver);

            if (typeof value === 'function' && typeof prop === 'string') {
                // Check if method should be logged
                const instanceSilent = (target as any)._silent === true;
                
                if (!instanceSilent && patternMatcher.matchesMethod(prop)) {
                    return MethodWrapper.wrapMethod(value, className, prop);
                }
            }

            return value;
        }
    });
}
