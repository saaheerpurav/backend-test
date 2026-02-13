# MentorEDGE AI Features Documentation

This document describes the AI-powered features implemented in MentorEDGE, including setup instructions, API endpoints, and usage examples.

## 📋 Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Setup](#setup)
- [Environment Variables](#environment-variables)
- [Database Setup](#database-setup)
- [API Endpoints](#api-endpoints)
- [Frontend Integration](#frontend-integration)
- [Testing](#testing)
- [Deployment](#deployment)

## 🎯 Overview

MentorEDGE includes AI-powered features to support academic and research activities:

1. **AI Chat Assistant** - Conversational AI assistant for academic queries
2. **Research Tools Suite** - AI-powered tools for research activities:
   - Topic Validator
   - Hypothesis Generator
   - Literature Review Assistant
   - Research Plan Generator

All AI features are powered by OpenAI's GPT-4 model and integrate seamlessly with the MentorEDGE backend and frontend.

## ✨ Features

### 1. AI Chat Assistant

- Persistent chat sessions with conversation history
- Context-aware responses using conversation history
- Token usage tracking per session
- Session management (create, update, delete)

### 2. Research Tools

- **Topic Validator**: Analyzes research topics for clarity, scope, and relevance
- **Hypothesis Generator**: Generates testable research hypotheses
- **Literature Review Assistant**: Provides literature summaries and key paper suggestions
- **Research Plan Generator**: Creates comprehensive step-by-step research plans

## 🔧 Setup

### 1. Install Dependencies

The OpenAI package should already be installed. If not:

```bash
cd backend
npm install openai
```

### 2. Environment Variables

Add the following to your `.env` file:

```env
# OpenAI Configuration
OPENAI_API_KEY=your_openai_api_key_here
```

**Important**: Never commit your API key to version control. Always use environment variables.

### 3. Database Setup

Run the AI schema migration on your Supabase database:

```sql
-- Run the SQL file in your Supabase SQL editor
-- File: database/ai-system-schema.sql
```

This creates the following tables:
- `ai_chat_sessions` - Chat session metadata
- `ai_chat_messages` - Individual chat messages
- `research_tool_usage` - Research tool usage logs
- `ai_usage_analytics` - Aggregated usage statistics

## 🌐 API Endpoints

All AI endpoints are prefixed with `/api/ai` and require authentication (Bearer token).

### Chat Assistant Endpoints

#### Create Chat Session
```http
POST /api/ai/chat/sessions
Authorization: Bearer <token>
Content-Type: application/json

{
  "title": "Optional session title"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "id": "session-uuid",
    "user_id": "user-uuid",
    "title": "Chat Session",
    "created_at": "2024-01-01T00:00:00Z",
    "message_count": 0,
    "total_tokens_used": 0,
    "is_active": true
  }
}
```

#### Get Chat Sessions
```http
GET /api/ai/chat/sessions?limit=50&offset=0
Authorization: Bearer <token>
```

#### Get Chat Session with Messages
```http
GET /api/ai/chat/sessions/:sessionId
Authorization: Bearer <token>
```

#### Send Message
```http
POST /api/ai/chat/sessions/:sessionId/messages
Authorization: Bearer <token>
Content-Type: application/json

{
  "message": "What is machine learning?"
}
```

**Response:**
```json
{
  "success": true,
  "data": {
    "userMessage": { ... },
    "assistantMessage": { ... },
    "tokensUsed": 150,
    "processingTimeMs": 2500
  }
}
```

#### Update Chat Session
```http
PUT /api/ai/chat/sessions/:sessionId
Authorization: Bearer <token>
Content-Type: application/json

{
  "title": "New title",
  "is_active": false
}
```

#### Delete Chat Session
```http
DELETE /api/ai/chat/sessions/:sessionId
Authorization: Bearer <token>
```

### Research Tools Endpoints

#### Validate Topic
```http
POST /api/ai/research/validate-topic
Authorization: Bearer <token>
Content-Type: application/json

{
  "topic": "The impact of machine learning on healthcare"
}
```

#### Generate Hypotheses
```http
POST /api/ai/research/generate-hypotheses
Authorization: Bearer <token>
Content-Type: application/json

{
  "researchArea": "Machine Learning in Healthcare"
}
```

#### Literature Review
```http
POST /api/ai/research/literature-review
Authorization: Bearer <token>
Content-Type: application/json

{
  "topic": "Deep learning for medical diagnosis",
  "numPapers": 10
}
```

#### Research Plan
```http
POST /api/ai/research/research-plan
Authorization: Bearer <token>
Content-Type: application/json

{
  "researchGoal": "Develop an AI system for early cancer detection"
}
```

#### Get Usage History
```http
GET /api/ai/research/usage-history?limit=50&offset=0&toolType=topic_validator
Authorization: Bearer <token>
```

#### Get Usage Analytics
```http
GET /api/ai/usage/analytics?days=30
Authorization: Bearer <token>
```

## 📱 Frontend Integration

The frontend includes a TypeScript service (`services/aiService.ts`) with all necessary functions:

```typescript
import {
  createChatSession,
  getChatSessions,
  sendChatMessage,
  validateTopic,
  generateHypotheses,
  generateLiteratureReview,
  generateResearchPlan,
} from '../services/aiService';

// Example: Create and use a chat session
const session = await createChatSession('Research Discussion');
const response = await sendChatMessage(session.id, 'Explain machine learning');

// Example: Validate a research topic
const validation = await validateTopic('AI in healthcare');

// Example: Generate hypotheses
const hypotheses = await generateHypotheses('Computer Vision');
```

### Error Handling

All functions throw errors on failure. Use try-catch blocks:

```typescript
try {
  const result = await validateTopic('My research topic');
  console.log(result.analysis);
} catch (error) {
  console.error('Validation failed:', error.message);
  // Handle error (show user-friendly message, etc.)
}
```

## 🧪 Testing

### Test Scripts

Use the provided test scripts in `backend/tests/`:

```bash
# Test AI chat assistant
node tests/test-ai-chat.js

# Test research tools
node tests/test-research-tools.js

# Test all AI features
node tests/test-ai-complete.js
```

### Manual Testing

1. **Health Check** - Verify OpenAI is configured:
```bash
curl http://localhost:5000/health
```

Response should include:
```json
{
  "services": {
    "openai": "configured"
  }
}
```

2. **Create Chat Session** (replace `<token>` with actual JWT):
```bash
curl -X POST http://localhost:5000/api/ai/chat/sessions \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"title": "Test Chat"}'
```

## 🚀 Deployment

### Environment Variables on Render/Supabase

When deploying to production:

1. **Add OpenAI API Key** to your environment variables:
   - In Render: Project Settings → Environment
   - Key: `OPENAI_API_KEY`
   - Value: Your OpenAI API key

2. **Database Migration**:
   - Run `database/ai-system-schema.sql` in your Supabase SQL editor
   - Verify tables are created with RLS policies

3. **Health Check**:
   - Verify `/health` endpoint shows OpenAI as "configured"
   - Test a simple chat message to ensure API connectivity

### Rate Limiting

The OpenAI API has rate limits based on your plan:
- **Free tier**: Limited requests per minute
- **Pay-as-you-go**: Higher limits

The backend handles rate limit errors gracefully and returns appropriate error messages.

### Cost Management

Monitor token usage through:
- Usage analytics endpoint (`/api/ai/usage/analytics`)
- OpenAI dashboard
- Database analytics table

Consider implementing user-level rate limits if needed.

## 🔒 Security

1. **API Key Security**:
   - Never expose OpenAI API key in frontend code
   - Always use environment variables
   - Rotate keys if compromised

2. **Authentication**:
   - All endpoints require valid JWT tokens
   - User data is isolated via RLS policies

3. **Input Validation**:
   - All user inputs are validated
   - Messages are sanitized before sending to OpenAI

4. **Error Handling**:
   - API errors don't expose sensitive information
   - User-friendly error messages

## 📊 Monitoring

### Usage Analytics

The system tracks:
- Total requests per user
- Token usage per user
- Chat messages count
- Research tools usage count

Access via `/api/ai/usage/analytics`.

### Logging

All AI API calls are logged with:
- User ID
- Endpoint accessed
- Token usage
- Processing time
- Errors (if any)

Check server logs for detailed information.

## 🐛 Troubleshooting

### OpenAI API Key Not Working

1. Verify key is set in environment: `echo $OPENAI_API_KEY`
2. Check key is valid in OpenAI dashboard
3. Verify billing/quota is sufficient

### Rate Limit Errors

- Check your OpenAI plan limits
- Implement request queuing if needed
- Consider upgrading plan

### Database Errors

- Verify schema migration completed successfully
- Check RLS policies are correct
- Verify user has proper permissions

### Frontend Connection Issues

- Verify backend URL in frontend config
- Check CORS settings
- Verify authentication token is valid

## 📚 Additional Resources

- [OpenAI API Documentation](https://platform.openai.com/docs)
- [Supabase RLS Documentation](https://supabase.com/docs/guides/auth/row-level-security)
- [MentorEDGE Backend README](./README.md)

## 🤝 Support

For issues or questions:
1. Check this documentation
2. Review server logs
3. Check OpenAI API status
4. Contact the development team

