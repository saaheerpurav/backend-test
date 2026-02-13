# ✅ AI Features Ready to Use!

Your OpenAI API is fully configured and working! 🎉

## 🚀 Quick Start

### 1. Verify Backend Health

Check that everything is working:

```bash
curl http://localhost:5000/health
```

Should return:
```json
{
  "status": "OK",
  "services": {
    "openai": "configured"
  }
}
```

### 2. Test AI Chat Assistant

First, get an auth token (from your app login), then:

```bash
# Set your auth token
export AUTH_TOKEN=your_jwt_token

# Create a chat session
curl -X POST http://localhost:5000/api/ai/chat/sessions \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title": "My First Chat"}'

# Send a message (replace SESSION_ID from above)
curl -X POST http://localhost:5000/api/ai/chat/sessions/SESSION_ID/messages \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "What is machine learning?"}'
```

### 3. Test Research Tools

```bash
# Validate a research topic
curl -X POST http://localhost:5000/api/ai/research/validate-topic \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"topic": "Machine learning applications in healthcare"}'

# Generate hypotheses
curl -X POST http://localhost:5000/api/ai/research/generate-hypotheses \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"researchArea": "Deep learning for NLP"}'

# Generate literature review
curl -X POST http://localhost:5000/api/ai/research/literature-review \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"topic": "Reinforcement learning", "numPapers": 5}'

# Generate research plan
curl -X POST http://localhost:5000/api/ai/research/research-plan \
  -H "Authorization: Bearer $AUTH_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"researchGoal": "Develop a new image classification algorithm"}'
```

### 4. Run Full Test Suite

```bash
# Make sure backend is running
npm run dev

# In another terminal, run tests
node tests/test-ai-features.js
```

## 📱 Frontend Usage

### Import the Service

```typescript
import { aiService } from '../services/aiService';
```

### Example: Chat Assistant

```typescript
// Create a chat session
const session = await aiService.createChatSession('Research Discussion');

// Send messages
const response = await aiService.sendMessage(
  session.data.id,
  'What is machine learning?'
);

console.log('AI Response:', response.data.assistantMessage.content);
```

### Example: Research Tools

```typescript
// Validate topic
const validation = await aiService.validateResearchTopic(
  'Machine learning in healthcare'
);
console.log('Analysis:', validation.data.analysis);

// Generate hypotheses
const hypotheses = await aiService.generateHypotheses(
  'Deep learning for NLP'
);
console.log('Hypotheses:', hypotheses.data.hypotheses);

// Literature review
const litReview = await aiService.generateLiteratureReview(
  'Reinforcement learning',
  10
);
console.log('Review:', litReview.data.literatureReview);

// Research plan
const plan = await aiService.generateResearchPlan(
  'Develop new image classification algorithm'
);
console.log('Plan:', plan.data.researchPlan);
```

## 📊 Monitor Usage

```typescript
// Get usage analytics
const analytics = await aiService.getUsageAnalytics(30); // last 30 days

// Get research tool history
const history = await aiService.getResearchToolUsageHistory(50);
```

## 🎯 Available Features

### ✅ AI Chat Assistant
- Context-aware conversations
- Session management
- Message history
- Token tracking

### ✅ Research Tools
- **Topic Validator** - Analyze research topics
- **Hypothesis Generator** - Generate hypotheses
- **Literature Review Assistant** - Get paper suggestions
- **Research Plan Generator** - Create research plans

### ✅ Analytics
- Usage tracking
- Token consumption
- Research tool history

## 💡 Tips

1. **Cost Optimization**:
   - Monitor usage at: https://platform.openai.com/usage
   - Set billing alerts
   - Consider using `gpt-3.5-turbo` for simpler queries (cheaper)

2. **Error Handling**:
   ```typescript
   try {
     const result = await aiService.sendMessage(sessionId, message);
     // Handle success
   } catch (error) {
     // Handle error (rate limits, API errors, etc.)
     console.error('Error:', error.message);
   }
   ```

3. **Loading States**:
   - AI requests can take 2-5 seconds
   - Show loading indicators to users
   - Implement timeouts for long requests

## 📚 Documentation

- **Quick Start**: `docs/AI_FEATURES_QUICK_START.md`
- **Complete Guide**: `docs/AI_FEATURES_README.md`
- **API Documentation**: `docs/AI_FEATURES_API.md`
- **Deployment**: `docs/AI_DEPLOYMENT.md`

## 🔍 Troubleshooting

### Backend not responding?
- Check if server is running: `npm run dev`
- Verify port: default is 5000
- Check logs for errors

### API errors?
- Check OpenAI status: https://status.openai.com/
- Verify API key is still valid
- Check quota/billing: https://platform.openai.com/account/billing

### Database errors?
- Verify schema is deployed: `database/ai-system-schema.sql`
- Check Supabase connection
- Verify service role key is set

## 🎉 You're All Set!

Your AI features are fully configured and ready to use. Start building amazing AI-powered features for your users!

---

**Next Steps:**
1. ✅ OpenAI configured (Done!)
2. ⬜ Deploy database schema (if not done)
3. ⬜ Test from frontend app
4. ⬜ Monitor usage and costs
5. ⬜ Build amazing features! 🚀

