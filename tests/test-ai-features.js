/**
 * Test script for AI Features
 * Tests all AI endpoints (Chat Assistant, Research Tools)
 * 
 * Usage:
 *   node tests/test-ai-features.js
 * 
 * Environment:
 *   - Set AUTH_TOKEN environment variable with a valid JWT token
 *   - Set BACKEND_URL (default: http://localhost:5000)
 */

require('dotenv').config();
const fetch = require('node-fetch');

// Configuration
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:5000';
const AUTH_TOKEN = process.env.AUTH_TOKEN;

if (!AUTH_TOKEN) {
  console.error('❌ Error: AUTH_TOKEN environment variable is required');
  console.log('💡 Get a token by logging in through the app or API');
  process.exit(1);
}

// Test colors
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

// Helper function to make API requests
async function apiRequest(endpoint, options = {}) {
  const url = `${BACKEND_URL}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${AUTH_TOKEN}`,
    ...options.headers,
  };

  const config = {
    ...options,
    headers,
  };

  try {
    const response = await fetch(url, config);
    const data = await response.json();
    return { status: response.status, data };
  } catch (error) {
    return { error: error.message };
  }
}

// Test results
let testsPassed = 0;
let testsFailed = 0;

function logTest(name, passed, message = '') {
  if (passed) {
    console.log(`${colors.green}✓${colors.reset} ${name}`);
    testsPassed++;
  } else {
    console.log(`${colors.red}✗${colors.reset} ${name}`);
    if (message) console.log(`  ${colors.red}→${colors.reset} ${message}`);
    testsFailed++;
  }
}

// =====================================================
// Health Check
// =====================================================
async function testHealthCheck() {
  console.log(`\n${colors.cyan}=== Health Check ===${colors.reset}`);
  
  try {
    const response = await fetch(`${BACKEND_URL}/health`);
    const data = await response.json();
    
    if (data.status === 'OK' && data.services) {
      logTest('Health check passed', true);
      console.log(`  OpenAI Status: ${data.services.openai || 'unknown'}`);
      return true;
    } else {
      logTest('Health check failed', false, 'Invalid response format');
      return false;
    }
  } catch (error) {
    logTest('Health check failed', false, error.message);
    return false;
  }
}

// =====================================================
// Chat Assistant Tests
// =====================================================
let testSessionId = null;

async function testCreateChatSession() {
  console.log(`\n${colors.cyan}=== Chat Assistant: Create Session ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/chat/sessions', {
    method: 'POST',
    body: JSON.stringify({ title: 'Test Chat Session' }),
  });

  if (error) {
    logTest('Create chat session', false, error);
    return false;
  }

  if (status === 200 || status === 201) {
    if (data.success && data.data && data.data.id) {
      testSessionId = data.data.id;
      logTest('Create chat session', true);
      console.log(`  Session ID: ${testSessionId}`);
      return true;
    } else {
      logTest('Create chat session', false, 'Missing session ID in response');
      return false;
    }
  } else {
    logTest('Create chat session', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    return false;
  }
}

async function testGetChatSessions() {
  console.log(`\n${colors.cyan}=== Chat Assistant: Get Sessions ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/chat/sessions');

  if (error) {
    logTest('Get chat sessions', false, error);
    return false;
  }

  if (status === 200 && data.success && Array.isArray(data.data)) {
    logTest('Get chat sessions', true);
    console.log(`  Found ${data.data.length} session(s)`);
    return true;
  } else {
    logTest('Get chat sessions', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    return false;
  }
}

async function testSendMessage() {
  if (!testSessionId) {
    console.log(`\n${colors.yellow}⚠ Skipping send message test (no session ID)${colors.reset}`);
    return false;
  }

  console.log(`\n${colors.cyan}=== Chat Assistant: Send Message ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest(
    `/api/ai/chat/sessions/${testSessionId}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({
        message: 'What is machine learning?',
      }),
    }
  );

  if (error) {
    logTest('Send message', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.assistantMessage) {
    logTest('Send message', true);
    console.log(`  Tokens used: ${data.data.tokensUsed || 'N/A'}`);
    console.log(`  Processing time: ${data.data.processingTimeMs || 'N/A'}ms`);
    return true;
  } else {
    logTest('Send message', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    if (data.error && data.error.includes('OpenAI')) {
      console.log(`  ${colors.yellow}⚠ OpenAI API may not be configured${colors.reset}`);
    }
    return false;
  }
}

async function testGetChatSession() {
  if (!testSessionId) {
    console.log(`\n${colors.yellow}⚠ Skipping get session test (no session ID)${colors.reset}`);
    return false;
  }

  console.log(`\n${colors.cyan}=== Chat Assistant: Get Session ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest(
    `/api/ai/chat/sessions/${testSessionId}`
  );

  if (error) {
    logTest('Get chat session', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.messages) {
    logTest('Get chat session', true);
    console.log(`  Messages: ${data.data.messages.length}`);
    return true;
  } else {
    logTest('Get chat session', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    return false;
  }
}

// =====================================================
// Research Tools Tests
// =====================================================

async function testValidateResearchTopic() {
  console.log(`\n${colors.cyan}=== Research Tools: Validate Topic ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/research/validate-topic', {
    method: 'POST',
    body: JSON.stringify({
      topic: 'Machine learning applications in healthcare',
    }),
  });

  if (error) {
    logTest('Validate research topic', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.analysis) {
    logTest('Validate research topic', true);
    console.log(`  Tokens used: ${data.data.tokensUsed || 'N/A'}`);
    return true;
  } else {
    logTest('Validate research topic', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    if (data.error && data.error.includes('OpenAI')) {
      console.log(`  ${colors.yellow}⚠ OpenAI API may not be configured${colors.reset}`);
    }
    return false;
  }
}

async function testGenerateHypotheses() {
  console.log(`\n${colors.cyan}=== Research Tools: Generate Hypotheses ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/research/generate-hypotheses', {
    method: 'POST',
    body: JSON.stringify({
      researchArea: 'Deep learning for natural language processing',
    }),
  });

  if (error) {
    logTest('Generate hypotheses', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.hypotheses) {
    logTest('Generate hypotheses', true);
    console.log(`  Tokens used: ${data.data.tokensUsed || 'N/A'}`);
    return true;
  } else {
    logTest('Generate hypotheses', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    if (data.error && data.error.includes('OpenAI')) {
      console.log(`  ${colors.yellow}⚠ OpenAI API may not be configured${colors.reset}`);
    }
    return false;
  }
}

async function testGenerateLiteratureReview() {
  console.log(`\n${colors.cyan}=== Research Tools: Literature Review ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/research/literature-review', {
    method: 'POST',
    body: JSON.stringify({
      topic: 'Reinforcement learning in robotics',
      numPapers: 5,
    }),
  });

  if (error) {
    logTest('Generate literature review', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.literatureReview) {
    logTest('Generate literature review', true);
    console.log(`  Tokens used: ${data.data.tokensUsed || 'N/A'}`);
    return true;
  } else {
    logTest('Generate literature review', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    if (data.error && data.error.includes('OpenAI')) {
      console.log(`  ${colors.yellow}⚠ OpenAI API may not be configured${colors.reset}`);
    }
    return false;
  }
}

async function testGenerateResearchPlan() {
  console.log(`\n${colors.cyan}=== Research Tools: Research Plan ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/research/research-plan', {
    method: 'POST',
    body: JSON.stringify({
      researchGoal: 'Develop a new algorithm for image classification using deep learning',
    }),
  });

  if (error) {
    logTest('Generate research plan', false, error);
    return false;
  }

  if (status === 200 && data.success && data.data.researchPlan) {
    logTest('Generate research plan', true);
    console.log(`  Tokens used: ${data.data.tokensUsed || 'N/A'}`);
    return true;
  } else {
    logTest('Generate research plan', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    if (data.error && data.error.includes('OpenAI')) {
      console.log(`  ${colors.yellow}⚠ OpenAI API may not be configured${colors.reset}`);
    }
    return false;
  }
}

async function testGetUsageHistory() {
  console.log(`\n${colors.cyan}=== Research Tools: Usage History ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/research/usage-history?limit=10');

  if (error) {
    logTest('Get usage history', false, error);
    return false;
  }

  if (status === 200 && data.success && Array.isArray(data.data)) {
    logTest('Get usage history', true);
    console.log(`  Found ${data.data.length} usage record(s)`);
    return true;
  } else {
    logTest('Get usage history', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    return false;
  }
}

async function testGetUsageAnalytics() {
  console.log(`\n${colors.cyan}=== AI: Usage Analytics ===${colors.reset}`);
  
  const { status, data, error } = await apiRequest('/api/ai/usage/analytics?days=30');

  if (error) {
    logTest('Get usage analytics', false, error);
    return false;
  }

  if (status === 200 && data.success && Array.isArray(data.data)) {
    logTest('Get usage analytics', true);
    console.log(`  Found ${data.data.length} analytics record(s)`);
    return true;
  } else {
    logTest('Get usage analytics', false, `Status: ${status}, ${data.error || 'Unknown error'}`);
    return false;
  }
}

// =====================================================
// Main Test Runner
// =====================================================

async function runAllTests() {
  console.log(`${colors.blue}╔════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.blue}║   MentorEDGE AI Features Test Suite   ║${colors.reset}`);
  console.log(`${colors.blue}╚════════════════════════════════════════╝${colors.reset}`);
  console.log(`\nBackend URL: ${BACKEND_URL}`);
  console.log(`Auth Token: ${AUTH_TOKEN ? AUTH_TOKEN.substring(0, 20) + '...' : 'NOT SET'}\n`);

  // Health check
  const healthOk = await testHealthCheck();
  if (!healthOk) {
    console.log(`\n${colors.red}❌ Health check failed. Please ensure the backend is running.${colors.reset}`);
    return;
  }

  // Chat Assistant tests
  await testCreateChatSession();
  await testGetChatSessions();
  await testSendMessage();
  await testGetChatSession();

  // Research Tools tests
  await testValidateResearchTopic();
  await testGenerateHypotheses();
  await testGenerateLiteratureReview();
  await testGenerateResearchPlan();
  await testGetUsageHistory();
  await testGetUsageAnalytics();

  // Cleanup: Delete test session
  if (testSessionId) {
    console.log(`\n${colors.cyan}=== Cleanup: Delete Test Session ===${colors.reset}`);
    await apiRequest(`/api/ai/chat/sessions/${testSessionId}`, { method: 'DELETE' });
    console.log(`${colors.green}✓${colors.reset} Test session deleted`);
  }

  // Summary
  console.log(`\n${colors.blue}╔════════════════════════════════════════╗${colors.reset}`);
  console.log(`${colors.blue}║           Test Summary                  ║${colors.reset}`);
  console.log(`${colors.blue}╚════════════════════════════════════════╝${colors.reset}`);
  console.log(`${colors.green}✓ Passed: ${testsPassed}${colors.reset}`);
  console.log(`${colors.red}✗ Failed: ${testsFailed}${colors.reset}`);
  console.log(`Total: ${testsPassed + testsFailed}\n`);

  if (testsFailed === 0) {
    console.log(`${colors.green}🎉 All tests passed!${colors.reset}\n`);
  } else {
    console.log(`${colors.yellow}⚠ Some tests failed. Check OpenAI API configuration.${colors.reset}\n`);
  }
}

// Run tests
runAllTests().catch((error) => {
  console.error(`${colors.red}❌ Test runner error:${colors.reset}`, error);
  process.exit(1);
});

