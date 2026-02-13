/**
 * Complete test script for all AI features
 * 
 * Usage:
 *   node tests/test-ai-complete.js
 * 
 * This script runs both chat and research tools tests sequentially
 */

require('dotenv').config();

const { exec } = require('child_process');
const path = require('path');
const util = require('util');
const execPromise = util.promisify(exec);

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logSection(message) {
  log(`\n${'='.repeat(60)}`, 'cyan');
  log(message, 'cyan');
  log('='.repeat(60), 'cyan');
}

async function runTest(scriptPath) {
  try {
    log(`\nRunning: ${scriptPath}`, 'blue');
    const { stdout, stderr } = await execPromise(`node ${scriptPath}`, {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env },
    });
    
    if (stdout) console.log(stdout);
    if (stderr) console.error(stderr);
    
    return true;
  } catch (error) {
    log(`❌ Test failed: ${error.message}`, 'red');
    if (error.stdout) console.log(error.stdout);
    if (error.stderr) console.error(error.stderr);
    return false;
  }
}

async function main() {
  logSection('MentorEDGE AI Features - Complete Test Suite');

  // Check prerequisites
  if (!process.env.OPENAI_API_KEY) {
    log('⚠️  Warning: OPENAI_API_KEY not set in environment', 'yellow');
  }

  if (!process.env.TEST_TOKEN) {
    log('❌ Error: TEST_TOKEN not set in environment', 'red');
    log('Please set TEST_TOKEN before running tests:', 'yellow');
    log('  export TEST_TOKEN=your_jwt_token', 'yellow');
    log('  node tests/test-ai-complete.js', 'yellow');
    process.exit(1);
  }

  const tests = [
    {
      name: 'AI Chat Assistant Tests',
      path: 'tests/test-ai-chat.js',
    },
    {
      name: 'Research Tools Tests',
      path: 'tests/test-research-tools.js',
    },
  ];

  const results = [];

  for (const test of tests) {
    logSection(test.name);
    const success = await runTest(test.path);
    results.push({ name: test.name, success });
    
    // Small delay between test suites
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  // Summary
  logSection('Test Summary');
  
  results.forEach(result => {
    if (result.success) {
      log(`✅ ${result.name}`, 'green');
    } else {
      log(`❌ ${result.name}`, 'red');
    }
  });

  const allPassed = results.every(r => r.success);
  const passedCount = results.filter(r => r.success).length;
  
  log(`\nResults: ${passedCount}/${results.length} test suites passed`, 
      allPassed ? 'green' : 'yellow');

  if (allPassed) {
    log('\n🎉 All tests passed!', 'green');
    process.exit(0);
  } else {
    log('\n⚠️  Some tests failed. Please review the output above.', 'yellow');
    process.exit(1);
  }
}

main().catch(error => {
  log(`\n❌ Fatal error: ${error.message}`, 'red');
  console.error(error);
  process.exit(1);
});

