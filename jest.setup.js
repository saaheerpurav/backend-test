// Jest setup file for backend tests
// This file runs before each test suite

// Set test environment variables
process.env.NODE_ENV = 'test';
process.env.PORT = '5555';
process.env.JWT_SECRET = 'test-jwt-secret-key-for-testing-only';
// Add variables required by config/supabase.js to prevent crash on load
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';

// Mock console methods to reduce noise in test output
global.console = {
    ...console,
    // Keep error and warn for debugging
    error: jest.fn(),
    warn: jest.fn(),
    // Suppress log, debug, info in tests
    log: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
};

// Set longer timeout for integration tests
jest.setTimeout(10000);

// Clean up after all tests
afterAll(async () => {
    // Close any open connections, cleanup resources
    await new Promise(resolve => setTimeout(resolve, 500));
});
