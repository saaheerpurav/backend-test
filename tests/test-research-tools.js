/**
 * Test script for Research Tools endpoints
 * 
 * Usage:
 *   node tests/test-research-tools.js
 * 
 * Prerequisites:
 *   - OpenAI API key must be set in environment (OPENAI_API_KEY)
 *   - Backend server must be running
 *   - Valid JWT token required (replace TOKEN constant)
 *   - User must exist in database
 */

require('dotenv').config();
const fetch = require('node-fetch');

// Configuration
const BASE_URL = process.env.BACKEND_URL || 'http://localhost:5000';
const TOKEN = process.env.TEST_TOKEN || 'YOUR_JWT_TOKEN_HERE'; // Replace with actual token

// Colors for console output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function logSuccess(message) {
  log(`✅ ${message}`, 'green');
}

function logError(message) {
  log(`❌ ${message}`, 'red');
}

function logInfo(message) {
  log(`ℹ️  ${message}`, 'blue');
}

function logWarning(message) {
  log(`⚠️  ${message}`, 'yellow');
}

async function makeRequest(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const config = {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${TOKEN}`,
      ...options.headers,
    },
  };

  try {
    const response = await fetch(url, config);
    const data = await response.json();
    return { response, data };
  } catch (error) {
    throw new Error(`Request failed: ${error.message}`);
  }
}

async function testTopicValidator() {
  logInfo('Testing Topic Validator...');
  try {
    const testTopic = 'The application of machine learning algorithms in healthcare diagnostics';

    const { response, data } = await makeRequest('/api/ai/research/validate-topic', {
      method: 'POST',
      body: JSON.stringify({ topic: testTopic }),
    });

    if (response.ok && data.success) {
      logSuccess('Topic validation completed');
      logInfo(`Tokens used: ${data.data.tokensUsed}`);
      logInfo(`Processing time: ${data.processingTimeMs}ms`);
      logInfo(`Analysis preview: ${data.data.analysis.substring(0, 150)}...`);
      return data.data;
    } else {
      logError(`Topic validation failed: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Topic validator error: ${error.message}`);
    return null;
  }
}

async function testHypothesisGenerator() {
  logInfo('Testing Hypothesis Generator...');
  try {
    const researchArea = 'Natural Language Processing in Education';

    const { response, data } = await makeRequest('/api/ai/research/generate-hypotheses', {
      method: 'POST',
      body: JSON.stringify({ researchArea }),
    });

    if (response.ok && data.success) {
      logSuccess('Hypotheses generated successfully');
      logInfo(`Tokens used: ${data.data.tokensUsed}`);
      logInfo(`Processing time: ${data.processingTimeMs}ms`);
      logInfo(`Hypotheses preview: ${data.data.hypotheses.substring(0, 150)}...`);
      return data.data;
    } else {
      logError(`Hypothesis generation failed: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Hypothesis generator error: ${error.message}`);
    return null;
  }
}

async function testLiteratureReview() {
  logInfo('Testing Literature Review Assistant...');
  try {
    const topic = 'Deep Learning for Medical Image Analysis';
    const numPapers = 5;

    const { response, data } = await makeRequest('/api/ai/research/literature-review', {
      method: 'POST',
      body: JSON.stringify({ topic, numPapers }),
    });

    if (response.ok && data.success) {
      logSuccess('Literature review generated successfully');
      logInfo(`Tokens used: ${data.data.tokensUsed}`);
      logInfo(`Processing time: ${data.processingTimeMs}ms`);
      logInfo(`Review preview: ${data.data.literatureReview.substring(0, 150)}...`);
      return data.data;
    } else {
      logError(`Literature review failed: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Literature review error: ${error.message}`);
    return null;
  }
}

async function testResearchPlanGenerator() {
  logInfo('Testing Research Plan Generator...');
  try {
    const researchGoal = 'Develop an AI system for early detection of skin cancer using deep learning';

    const { response, data } = await makeRequest('/api/ai/research/research-plan', {
      method: 'POST',
      body: JSON.stringify({ researchGoal }),
    });

    if (response.ok && data.success) {
      logSuccess('Research plan generated successfully');
      logInfo(`Tokens used: ${data.data.tokensUsed}`);
      logInfo(`Processing time: ${data.processingTimeMs}ms`);
      logInfo(`Plan preview: ${data.data.researchPlan.substring(0, 150)}...`);
      return data.data;
    } else {
      logError(`Research plan generation failed: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Research plan generator error: ${error.message}`);
    return null;
  }
}

async function testUsageHistory() {
  logInfo('Testing Usage History retrieval...');
  try {
    const { response, data } = await makeRequest('/api/ai/research/usage-history?limit=10');

    if (response.ok && data.success) {
      logSuccess(`Retrieved ${data.data.length} usage records`);
      if (data.data.length > 0) {
        const lastRecord = data.data[0];
        logInfo(`Last tool used: ${lastRecord.tool_type}`);
        logInfo(`Status: ${lastRecord.status}`);
      }
      return data.data;
    } else {
      logError(`Failed to get usage history: ${data.error}`);
      return [];
    }
  } catch (error) {
    logError(`Usage history error: ${error.message}`);
    return [];
  }
}

async function testUsageAnalytics() {
  logInfo('Testing Usage Analytics retrieval...');
  try {
    const { response, data } = await makeRequest('/api/ai/usage/analytics?days=30');

    if (response.ok && data.success) {
      logSuccess(`Retrieved ${data.data.length} analytics records`);
      if (data.data.length > 0) {
        const latest = data.data[0];
        logInfo(`Date: ${latest.date}`);
        logInfo(`Total requests: ${latest.total_requests}`);
        logInfo(`Total tokens: ${latest.total_tokens_used}`);
      }
      return data.data;
    } else {
      logError(`Failed to get analytics: ${data.error}`);
      return [];
    }
  } catch (error) {
    logError(`Usage analytics error: ${error.message}`);
    return [];
  }
}

async function runTests() {
  log('\n🧪 Starting Research Tools Tests\n', 'blue');

  // Check prerequisites
  if (!process.env.OPENAI_API_KEY) {
    logWarning('OPENAI_API_KEY not set in environment');
  }

  if (TOKEN === 'YOUR_JWT_TOKEN_HERE') {
    logError('Please set TEST_TOKEN environment variable or update TOKEN constant');
    logInfo('Example: TEST_TOKEN=your_jwt_token node tests/test-research-tools.js');
    process.exit(1);
  }

  console.log('');

  // Test each research tool
  await testTopicValidator();
  console.log('');

  await testHypothesisGenerator();
  console.log('');

  await testLiteratureReview();
  console.log('');

  await testResearchPlanGenerator();
  console.log('');

  // Test usage tracking
  await testUsageHistory();
  console.log('');

  await testUsageAnalytics();
  console.log('');

  log('\n✅ All research tools tests completed!\n', 'green');
  logInfo('Note: Some tests may take 10-30 seconds due to OpenAI API processing time');
}

// Run tests
runTests().catch(error => {
  logError(`Test execution failed: ${error.message}`);
  console.error(error);
  process.exit(1);
});

