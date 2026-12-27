/**
 * Unified Error Logging Service for Cinema Roll
 * Provides mobile-friendly error logging with persistence and visibility controls
 */

import { isStaleChunkError, staleChunkReloadTriggered } from '../utils/staleChunkReload.js';
// An uncaught Firebase Auth network failure (its helper frame timing out) is a
// warning: kept in the in-app log, never re-said to Sentry (2026-12-27).
import { isAuthNetworkRejection } from '../utils/sentryBeforeSend.js';

class ErrorLogService {
  constructor () {
    this.logs = [];
    this.maxLogs = 500; // Limit to prevent memory issues
    this.storageKey = 'cinema_roll_error_logs';
    // Set by the store (setSignedInCheck); this file can't import Firebase.
    this.isSignedIn = null;
    this.loadLogsFromStorage();
  }

  setSignedInCheck (check) {
    this.isSignedIn = check;
  }

  /**
   * Log any type of message with automatic timestamping
   * @param {string} message - The message to log
   * @param {string} level - Log level: 'error', 'warn', 'info', 'debug'
   * @param {object} context - Optional context object for additional data
   */
  log (message, level = 'info', context = {}) {
    const logEntry = {
      id: Date.now() + Math.random(), // Unique ID
      timestamp: new Date().toISOString(),
      message: String(message),
      level,
      context,
      url: window.location.href,
      userAgent: navigator.userAgent.substring(0, 100) // Truncate for storage
    };

    // Add to beginning of array (newest first)
    this.logs.unshift(logEntry);

    // Trim to max size
    if (this.logs.length > this.maxLogs) {
      this.logs = this.logs.slice(0, this.maxLogs);
    }

    // Persist to localStorage
    this.saveLogsToStorage();

    // Also log to console for development
    if (level === 'error') {
      console.error(`[ErrorLog] ${message}`, context);
    } else if (level === 'warn') {
      console.warn(`[ErrorLog] ${message}`, context);
    } else {
      console.log(`[ErrorLog] ${message}`, context);
    }

    return logEntry;
  }

  /**
   * Convenience methods for different log levels
   */
  error (message, context = {}) {
    return this.log(message, 'error', context);
  }

  warn (message, context = {}) {
    return this.log(message, 'warn', context);
  }

  info (message, context = {}) {
    return this.log(message, 'info', context);
  }

  debug (message, context = {}) {
    return this.log(message, 'debug', context);
  }

  /**
   * Get all logs or filter by level
   * @param {string} level - Optional filter by log level
   * @returns {Array} Array of log entries
   */
  getLogs (level = null) {
    if (level) {
      return this.logs.filter(log => log.level === level);
    }
    return [...this.logs]; // Return copy to prevent mutation
  }

  /**
   * Clear all logs
   */
  clearLogs () {
    this.logs = [];
    this.saveLogsToStorage();
  }

  /**
   * Get logs as formatted text for copying
   * @returns {string} Formatted log text
   */
  getLogsAsText () {
    return this.logs.map(log => {
      const time = new Date(log.timestamp).toLocaleString();
      const contextStr = Object.keys(log.context).length > 0
        ? `\nContext: ${JSON.stringify(log.context, null, 2)}`
        : '';
      return `[${time}] ${log.level.toUpperCase()}: ${log.message}${contextStr}`;
    }).join('\n\n');
  }

  /**
   * Save logs to localStorage
   */
  saveLogsToStorage () {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.logs));
    } catch (error) {
      console.warn('Failed to save logs to localStorage:', error);
    }
  }

  /**
   * Load logs from localStorage
   */
  loadLogsFromStorage () {
    try {
      const stored = localStorage.getItem(this.storageKey);
      if (stored) {
        this.logs = JSON.parse(stored);
        // Clean up old logs (older than 7 days)
        const weekAgo = Date.now() - (7 * 24 * 60 * 60 * 1000);
        this.logs = this.logs.filter(log => new Date(log.timestamp).getTime() > weekAgo);
      }
    } catch (error) {
      console.warn('Failed to load logs from localStorage:', error);
      this.logs = [];
    }
  }

  /**
   * Get log statistics
   * @returns {object} Statistics about logs
   */
  getStats () {
    const stats = {
      total: this.logs.length,
      errors: this.logs.filter(l => l.level === 'error').length,
      warnings: this.logs.filter(l => l.level === 'warn').length,
      info: this.logs.filter(l => l.level === 'info').length,
      debug: this.logs.filter(l => l.level === 'debug').length
    };

    if (this.logs.length > 0) {
      stats.oldest = this.logs[this.logs.length - 1].timestamp;
      stats.newest = this.logs[0].timestamp;
    }

    return stats;
  }
}

// Create singleton instance
const errorLogService = new ErrorLogService();

// Global error handler to catch unhandled errors
// "Script error." with no file or line is all the browser tells us about an
// error in code from another origin (on iOS, usually something Safari put in
// the page). Sentry ignores it by default, but this handler re-said it through
// console.error, which CaptureConsole sends on (Sentry, 2026-10-20). Nothing
// in it can be traced, so it's a warning: kept in the in-app log, not sent.
export function isOpaqueScriptError (event) {
  return event?.message === 'Script error.' && !event.filename && !event.lineno;
}

// "ResizeObserver loop completed with undelivered notifications" (and Chrome's
// older "ResizeObserver loop limit exceeded") is the browser saying a resize it
// observed changed layout again, so the rest waits a frame. Nothing failed.
// Sentry ignores it by default, but this handler re-said it through
// console.error (Sentry, 2026-12-10: iPhone, picking the date sort on Home).
export function isResizeObserverLoop (event) {
  return /^ResizeObserver loop/.test(event?.message ?? '');
}

window.addEventListener('error', (event) => {
  const level = isOpaqueScriptError(event) || isResizeObserverLoop(event) ? 'warn' : 'error';
  errorLogService[level](`Unhandled Error: ${event.message}`, {
    filename: event.filename,
    lineno: event.lineno,
    colno: event.colno,
    stack: event.error?.stack
  });
});

// Global unhandled promise rejection handler
// A database refusal with nobody signed in is the expired session the app
// already signs out of (verifyRestoredSession), so any read still missing its
// own catch is a warning, not a Sentry issue (Sentry, 2026-10-15). Refused
// while signed in stays an error: that's a real rules problem.
export function isRefusedWithNoSignIn (reason, isSignedIn) {
  if (!isSignedIn || isSignedIn()) return false;
  return /permission[ _]denied/i.test(String(reason?.message ?? reason ?? ''));
}

// A screen file that failed or timed out after the router already reloaded
// over it is handled: the same rejection also escapes the router.push() that
// asked for the screen (Sentry, 2026-12-10: the iOS shell's search button).
// A stale chunk with NO reload (the once-per-route guard) stays an error.
export function isHandledStaleChunk (reason, reloading = staleChunkReloadTriggered) {
  return reloading() && isStaleChunkError(reason);
}

window.addEventListener('unhandledrejection', (event) => {
  const quiet = isRefusedWithNoSignIn(event.reason, errorLogService.isSignedIn) || isHandledStaleChunk(event.reason)
    || isAuthNetworkRejection(event.reason);
  const level = quiet ? 'warn' : 'error';
  errorLogService[level](`Unhandled Promise Rejection: ${event.reason}`, {
    promise: event.promise?.toString(),
    reason: event.reason?.toString(),
    stack: event.reason?.stack
  });
});

export default errorLogService;