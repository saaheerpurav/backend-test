module.exports = {
    testEnvironment: 'node',
    coverageDirectory: 'coverage',
    collectCoverageFrom: [
        '**/*.js',
        '!**/node_modules/**',
        '!**/tests/**',
        '!**/coverage/**',
        '!jest.config.js',
        '!**/test-*.js',
        '!**/check-*.js',
        '!**/debug-*.js',
        '!**/diagnose-*.js',
        '!**/validate-*.js',
        '!**/fix-*.js',
        '!**/*.config.js',
    ],
    coverageReporters: ['text', 'lcov', 'json', 'html'],
    // Enforce a baseline global coverage gate; ratchet these values upward as test depth improves.
    coverageThreshold: {
        global: {
            branches: 8,
            functions: 15,
            lines: 20,
            statements: 20,
        },
    },
    testMatch: [
        '**/__tests__/**/*.js',
        '**/?(*.)+(spec|test).js',
    ],
    testPathIgnorePatterns: [
        '/node_modules/',
        '/coverage/',
    ],
    verbose: true,
    testTimeout: 10000,
    setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
};
