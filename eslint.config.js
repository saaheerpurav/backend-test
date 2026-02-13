// ESLint flat config for ESLint v9+
const js = require('@eslint/js');

module.exports = [
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                // Node.js globals
                process: 'readonly',
                __dirname: 'readonly',
                __filename: 'readonly',
                module: 'readonly',
                require: 'readonly',
                exports: 'writable',
                console: 'readonly',
                Buffer: 'readonly',
                global: 'readonly',
                setTimeout: 'readonly',
                setInterval: 'readonly',
                clearTimeout: 'readonly',
                clearInterval: 'readonly',
                URL: 'readonly',
                // Jest globals
                describe: 'readonly',
                test: 'readonly',
                it: 'readonly',
                expect: 'readonly',
                beforeAll: 'readonly',
                afterAll: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                jest: 'readonly',
            },
        },
        rules: {
            // Error prevention
            'no-console': ['warn', { allow: ['log', 'warn', 'error'] }],
            'no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
            'no-undef': 'error',
            'no-var': 'error',
            'prefer-const': 'warn',

            // Best practices
            'eqeqeq': ['error', 'always'],
            'curly': ['warn', 'all'],
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-with': 'error',
            'no-new-func': 'error',

            // Async/await
            'no-async-promise-executor': 'error',
            'require-await': 'warn',

            // Code style
            'semi': ['error', 'always'],
            'comma-dangle': ['warn', 'always-multiline'],
        },
    },
    {
        ignores: [
            'node_modules/',
            'coverage/',
            'tests/',
            '*.config.js',
            'test-*.js',
            'check-*.js',
            'debug-*.js',
            'diagnose-*.js',
            'fix-*.js',
        ],
    },
];
