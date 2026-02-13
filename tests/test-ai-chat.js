/**
 * Test script for AI Chat Assistant endpoints
 * 
 * Usage:
 *   node tests/test-ai-chat.js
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

async function testHealthCheck() {
  logInfo('Testing health check endpoint...');
  try {
    const { response, data } = await makeRequest('/health', { method: 'GET' });
    if (response.ok && data.services?.openai) {
      logSuccess('Health check passed - OpenAI configured');
      return true;
    } else {
      logWarning('Health check passed but OpenAI not configured');
      return false;
    }
  } catch (error) {
    logError(`Health check failed: ${error.message}`);
    return false;
  }
}

async function testCreateChatSession() {
  logInfo('Testing create chat session...');
  try {
    const { response, data } = await makeRequest('/api/ai/chat/sessions', {
      method: 'POST',
      body: JSON.stringify({ title: 'Test Chat Session' }),
    });

    if (response.ok && data.success) {
      logSuccess(`Chat session created: ${data.data.id}`);
      return data.data;
    } else {
      logError(`Failed to create session: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Create session error: ${error.message}`);
    return null;
  }
}

async function testGetChatSessions() {
  logInfo('Testing get chat sessions...');
  try {
    const { response, data } = await makeRequest('/api/ai/chat/sessions?limit=10');

    if (response.ok && data.success) {
      logSuccess(`Retrieved ${data.data.length} chat sessions`);
      return data.data;
    } else {
      logError(`Failed to get sessions: ${data.error}`);
      return [];
    }
  } catch (error) {
    logError(`Get sessions error: ${error.message}`);
    return [];
  }
}

async function testSendMessage(sessionId) {
  logInfo('Testing send chat message...');
  try {
    const testMessage = 'Hello! Can you explain what machine learning is in simple terms?';
    
    const { response, data } = await makeRequest(`/api/ai/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message: testMessage }),
    });

    if (response.ok && data.success) {
      logSuccess('Message sent and received AI response');
      logInfo(`Tokens used: ${data.data.tokensUsed}`);
      logInfo(`Processing time: ${data.data.processingTimeMs}ms`);
      logInfo(`Response preview: ${data.data.assistantMessage.content.substring(0, 100)}...`);
      return data.data;
    } else {
      logError(`Failed to send message: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Send message error: ${error.message}`);
    return null;
  }
}

async function testGetChatSession(sessionId) {
  logInfo('Testing get chat session with messages...');
  try {
    const { response, data } = await makeRequest(`/api/ai/chat/sessions/${sessionId}`);

    if (response.ok && data.success) {
      logSuccess(`Retrieved session with ${data.data.messages.length} messages`);
      return data.data;
    } else {
      logError(`Failed to get session: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Get session error: ${error.message}`);
    return null;
  }
}

async function testUpdateChatSession(sessionId) {
  logInfo('Testing update chat session...');
  try {
    const { response, data } = await makeRequest(`/api/ai/chat/sessions/${sessionId}`, {
      method: 'PUT',
      body: JSON.stringify({ title: 'Updated Test Chat' }),
    });

    if (response.ok && data.success) {
      logSuccess('Chat session updated successfully');
      return data.data;
    } else {
      logError(`Failed to update session: ${data.error}`);
      return null;
    }
  } catch (error) {
    logError(`Update session error: ${error.message}`);
    return null;
  }
}

async function testDeleteChatSession(sessionId) {
  logInfo('Testing delete chat session...');
  try {
    const { response, data } = await makeRequest(`/api/ai/chat/sessions/${sessionId}`, {
      method: 'DELETE',
    });

    if (response.ok && data.success) {
      logSuccess('Chat session deleted successfully');
      return true;
    } else {
      logError(`Failed to delete session: ${data.error}`);
      return false;
    }
  } catch (error) {
    logError(`Delete session error: ${error.message}`);
    return false;
  }
}

async function runTests() {
  log('\n🧪 Starting AI Chat Assistant Tests\n', 'blue');

  // Check prerequisites
  if (!process.env.OPENAI_API_KEY) {
    logWarning('OPENAI_API_KEY not set in environment');
  }

  if (TOKEN === 'YOUR_JWT_TOKEN_HERE') {
    logError('Please set TEST_TOKEN environment variable or update TOKEN constant');
    logInfo('Example: TEST_TOKEN=your_jwt_token node tests/test-ai-chat.js');
    process.exit(1);
  }

  // Test health check
  const healthOk = await testHealthCheck();
  if (!healthOk) {
    logWarning('Continuing tests despite health check warning...');
  }

  console.log('');

  // Test create session
  const session = await testCreateChatSession();
  if (!session) {
    logError('Cannot continue without a session. Exiting.');
    process.exit(1);
  }

  const sessionId = session.id;

  // Test get sessions
  await testGetChatSessions();

  // Test send message
  await testSendMessage(sessionId);

  // Test get session with messages
  await testGetChatSession(sessionId);

  // Test update session
  await testUpdateChatSession(sessionId);

  // Test send another message for context
  logInfo('Sending follow-up message to test context...');
  await testSendMessage(sessionId);

  // Clean up: delete test session
  logInfo('Cleaning up test session...');
  await testDeleteChatSession(sessionId);

  log('\n✅ All tests completed!\n', 'green');
}

// Run tests
runTests().catch(error => {
  logError(`Test execution failed: ${error.message}`);
  console.error(error);
  process.exit(1);
});

