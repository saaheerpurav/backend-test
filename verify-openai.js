/**
 * Quick verification script for OpenAI API configuration
 * Verifies that the OpenAI API key is loaded and working
 * 
 * Usage:
 *   node verify-openai.js
 */

require('dotenv').config();
const { isOpenAIConfigured, initializeOpenAI, generateChatCompletion } = require('./services/openaiService');

console.log('🔍 Verifying OpenAI API Configuration...\n');

// Check if key is set
if (!process.env.OPENAI_API_KEY) {
  console.error('❌ OPENAI_API_KEY not found in environment variables');
  console.log('\n💡 To fix this:');
  console.log('   1. Create/update backend/.env file');
  console.log('   2. Add: OPENAI_API_KEY=sk-your_key_here');
  console.log('   3. Restart your server\n');
  process.exit(1);
}

console.log('✅ OPENAI_API_KEY found in environment');
console.log(`   Key prefix: ${process.env.OPENAI_API_KEY.substring(0, 7)}...`);

// Check if configured
if (!isOpenAIConfigured()) {
  console.error('❌ OpenAI is not configured (key may be invalid)');
  process.exit(1);
}

console.log('✅ OpenAI service reports as configured\n');

// Try to initialize
console.log('🔄 Initializing OpenAI client...');
try {
  const client = initializeOpenAI();
  if (!client) {
    console.error('❌ Failed to initialize OpenAI client');
    process.exit(1);
  }
  console.log('✅ OpenAI client initialized successfully\n');
} catch (error) {
  console.error('❌ Error initializing OpenAI client:', error.message);
  process.exit(1);
}

// Test with a simple API call
console.log('🧪 Testing OpenAI API with a simple request...');
const testMessage = [
  {
    role: 'user',
    content: 'Say "Hello, MentorEDGE!" if you can read this.',
  },
];

generateChatCompletion(testMessage, {
  model: 'gpt-3.5-turbo',
  max_tokens: 50,
  temperature: 0.7,
})
  .then(response => {
    console.log('✅ OpenAI API test successful!');
    console.log(`   Response: ${response.content}`);
    console.log(`   Tokens used: ${response.tokensUsed}`);
    console.log('\n🎉 OpenAI is fully configured and working!\n');
    process.exit(0);
  })
  .catch(error => {
    console.error('\n❌ OpenAI API test failed:');
    console.error(`   Error: ${error.message}`);
    
    if (error.message.includes('401') || error.message.includes('Invalid')) {
      console.log('\n💡 Possible issues:');
      console.log('   - API key is invalid or expired');
      console.log('   - API key doesn\'t have proper permissions');
      console.log('   - Check your key at: https://platform.openai.com/api-keys');
    } else if (error.message.includes('429')) {
      console.log('\n💡 Rate limit exceeded:');
      console.log('   - Wait a few minutes and try again');
      console.log('   - Check your usage limits at: https://platform.openai.com/account/billing/limits');
    } else if (error.message.includes('quota')) {
      console.log('\n💡 Quota exceeded:');
      console.log('   - Add payment method at: https://platform.openai.com/account/billing');
      console.log('   - Check your usage at: https://platform.openai.com/usage');
    } else {
      console.log('\n💡 Check OpenAI status: https://status.openai.com/');
    }
    
    console.log('');
    process.exit(1);
  });

