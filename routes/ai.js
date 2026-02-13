/**
 * AI Routes for MentorEDGE
 * Handles AI chat assistant and research tools endpoints
 */

const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');
const {
  isOpenAIConfigured,
  generateAcademicResponse,
  validateResearchTopic,
  generateHypotheses,
  generateLiteratureReview,
  generateResearchPlan,
  analyzeAbstract,
  generateChatCompletion,
  convertContentToLatex,
} = require('../services/openaiService');
const multer = require('multer');
const mammoth = require('mammoth');

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const docxUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (req, file, cb) => {
    if (file.mimetype !== DOCX_MIME && !file.originalname.toLowerCase().endsWith('.docx')) {
      return cb(new Error('Only .docx files are allowed'), false);
    }
    cb(null, true);
  },
});

// =====================================================
// AI Chat Assistant Routes
// =====================================================

/**
 * POST /api/ai/chat/sessions
 * Create a new chat session
 */
router.post('/chat/sessions', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { title } = req.body;

    const { data: session, error } = await supabase
      .from('ai_chat_sessions')
      .insert({
        user_id: userId,
        title: title || `Chat ${new Date().toLocaleDateString()}`,
        is_active: true,
      })
      .select()
      .single();

    if (error) { throw error; }

    res.json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/ai/chat/sessions
 * Get all chat sessions for the current user
 */
router.get('/chat/sessions', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { limit = 50, offset = 0 } = req.query;

    const { data: sessions, error } = await supabase
      .from('ai_chat_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('last_message_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) { throw error; }

    res.json({
      success: true,
      data: sessions || [],
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/ai/chat/sessions/:sessionId
 * Get a specific chat session with messages
 */
router.get('/chat/sessions/:sessionId', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { sessionId } = req.params;

    // Verify session belongs to user
    const { data: session, error: sessionError } = await supabase
      .from('ai_chat_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found',
      });
    }

    // Get messages for this session
    const { data: messages, error: messagesError } = await supabase
      .from('ai_chat_messages')
      .select('*')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true });

    if (messagesError) { throw messagesError; }

    res.json({
      success: true,
      data: {
        ...session,
        messages: messages || [],
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/chat/sessions/:sessionId/messages
 * Send a message and get AI response
 */
router.post('/chat/sessions/:sessionId/messages', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { sessionId } = req.params;
    const { message } = req.body;

    if (!message || typeof message !== 'string' || message.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Message is required',
      });
    }

    // Verify session belongs to user
    const { data: session, error: sessionError } = await supabase
      .from('ai_chat_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .single();

    if (sessionError || !session) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found',
      });
    }

    // Get conversation history (last 20 messages for context)
    const { data: historyMessages, error: historyError } = await supabase
      .from('ai_chat_messages')
      .select('role, content')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true })
      .limit(20);

    if (historyError) { throw historyError; }

    // Save user message
    const { data: userMessage, error: userMessageError } = await supabase
      .from('ai_chat_messages')
      .insert({
        session_id: sessionId,
        role: 'user',
        content: message.trim(),
        tokens_used: 0, // Will be updated if we track token usage per message
      })
      .select()
      .single();

    if (userMessageError) { throw userMessageError; }

    // Prepare conversation history for OpenAI
    const conversationHistory = (historyMessages || []).map(msg => ({
      role: msg.role,
      content: msg.content,
    }));

    // Generate AI response
    const startTime = Date.now();
    let aiResponse;
    let errorMessage = null;

    try {
      aiResponse = await generateAcademicResponse(message.trim(), conversationHistory);
    } catch (error) {
      console.error('OpenAI API error:', error);
      errorMessage = error.message;

      // Save error message
      const { error: errorSaveError } = await supabase
        .from('ai_chat_messages')
        .insert({
          session_id: sessionId,
          role: 'assistant',
          content: `I apologize, but I encountered an error: ${errorMessage}. Please try again.`,
          tokens_used: 0,
          error_message: errorMessage,
        });

      if (errorSaveError) { console.error('Failed to save error message:', errorSaveError); }

      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    // Save AI response
    const { data: assistantMessage, error: assistantMessageError } = await supabase
      .from('ai_chat_messages')
      .insert({
        session_id: sessionId,
        role: 'assistant',
        content: aiResponse.content,
        tokens_used: aiResponse.tokensUsed,
        metadata: {
          finishReason: aiResponse.finishReason,
          promptTokens: aiResponse.promptTokens,
          completionTokens: aiResponse.completionTokens,
          processingTimeMs: processingTime,
        },
      })
      .select()
      .single();

    if (assistantMessageError) { throw assistantMessageError; }

    // Update usage analytics
    await updateUsageAnalytics(userId, aiResponse.tokensUsed, 'chat');

    res.json({
      success: true,
      data: {
        userMessage,
        assistantMessage,
        tokensUsed: aiResponse.tokensUsed,
        processingTimeMs: processingTime,
      },
    });
  } catch (error) {
    console.error('AI chat message error:', error?.message || error);
    // Avoid generic 500 from global handler; return a safe message for client
    const isDev = process.env.NODE_ENV === 'development';
    const message = (error?.message && typeof error.message === 'string')
      ? error.message
      : 'Unable to process the message.';
    const safeMessage = isDev
      ? message
      : (message.includes('OpenAI') || message.includes('API')
        ? 'The AI assistant is temporarily unavailable. Please try again in a moment.'
        : 'Unable to save or load the conversation. Please try again.');
    return res.status(500).json({
      success: false,
      error: safeMessage,
    });
  }
});

/**
 * DELETE /api/ai/chat/sessions/:sessionId
 * Delete a chat session
 */
router.delete('/chat/sessions/:sessionId', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { sessionId } = req.params;

    // Verify session belongs to user and delete
    const { error } = await supabase
      .from('ai_chat_sessions')
      .delete()
      .eq('id', sessionId)
      .eq('user_id', userId);

    if (error) { throw error; }

    res.json({
      success: true,
      message: 'Chat session deleted successfully',
    });
  } catch (error) {
    next(error);
  }
});

/**
 * PUT /api/ai/chat/sessions/:sessionId
 * Update chat session (e.g., title, is_active)
 */
router.put('/chat/sessions/:sessionId', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { sessionId } = req.params;
    const { title, is_active } = req.body;

    const updateData = {};
    if (title !== undefined) { updateData.title = title; }
    if (is_active !== undefined) { updateData.is_active = is_active; }

    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({
        success: false,
        error: 'No fields to update',
      });
    }

    const { data: session, error } = await supabase
      .from('ai_chat_sessions')
      .update(updateData)
      .eq('id', sessionId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) { throw error; }

    if (!session) {
      return res.status(404).json({
        success: false,
        error: 'Chat session not found',
      });
    }

    res.json({
      success: true,
      data: session,
    });
  } catch (error) {
    next(error);
  }
});

// =====================================================
// Research Tools Routes
// =====================================================

/**
 * POST /api/ai/research/validate-topic
 * Validate a research topic
 */
router.post('/research/validate-topic', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { topic } = req.body;

    if (!topic || typeof topic !== 'string' || topic.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Research topic is required',
      });
    }

    const startTime = Date.now();
    let result;
    let errorMessage = null;

    try {
      result = await validateResearchTopic(topic.trim());
    } catch (error) {
      console.error('Topic validation error:', error);
      errorMessage = error.message;

      // Log failed usage
      await supabase.from('research_tool_usage').insert({
        user_id: userId,
        tool_type: 'topic_validator',
        input_data: { topic: topic.trim() },
        status: 'failed',
        error_message: errorMessage,
        processing_time_ms: Date.now() - startTime,
      });

      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    // Log successful usage
    await supabase.from('research_tool_usage').insert({
      user_id: userId,
      tool_type: 'topic_validator',
      input_data: { topic: topic.trim() },
      output_data: { analysis: result.analysis },
      tokens_used: result.tokensUsed,
      status: 'completed',
      processing_time_ms: processingTime,
    });

    // Update usage analytics
    await updateUsageAnalytics(userId, result.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: result,
      processingTimeMs: processingTime,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/research/generate-hypotheses
 * Generate research hypotheses
 */
router.post('/research/generate-hypotheses', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { researchArea } = req.body;

    if (!researchArea || typeof researchArea !== 'string' || researchArea.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Research area is required',
      });
    }

    const startTime = Date.now();
    let result;
    let errorMessage = null;

    try {
      result = await generateHypotheses(researchArea.trim());
    } catch (error) {
      console.error('Hypothesis generation error:', error);
      errorMessage = error.message;

      await supabase.from('research_tool_usage').insert({
        user_id: userId,
        tool_type: 'hypothesis_generator',
        input_data: { researchArea: researchArea.trim() },
        status: 'failed',
        error_message: errorMessage,
        processing_time_ms: Date.now() - startTime,
      });

      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    await supabase.from('research_tool_usage').insert({
      user_id: userId,
      tool_type: 'hypothesis_generator',
      input_data: { researchArea: researchArea.trim() },
      output_data: { hypotheses: result.hypotheses },
      tokens_used: result.tokensUsed,
      status: 'completed',
      processing_time_ms: processingTime,
    });

    await updateUsageAnalytics(userId, result.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: result,
      processingTimeMs: processingTime,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/research/literature-review
 * Generate literature review suggestions
 */
router.post('/research/literature-review', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { topic, numPapers = 10 } = req.body;

    if (!topic || typeof topic !== 'string' || topic.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Research topic is required',
      });
    }

    const startTime = Date.now();
    let result;
    let errorMessage = null;

    try {
      result = await generateLiteratureReview(topic.trim(), numPapers);
    } catch (error) {
      console.error('Literature review error:', error);
      errorMessage = error.message;

      await supabase.from('research_tool_usage').insert({
        user_id: userId,
        tool_type: 'literature_review',
        input_data: { topic: topic.trim(), numPapers },
        status: 'failed',
        error_message: errorMessage,
        processing_time_ms: Date.now() - startTime,
      });

      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    await supabase.from('research_tool_usage').insert({
      user_id: userId,
      tool_type: 'literature_review',
      input_data: { topic: topic.trim(), numPapers },
      output_data: { literatureReview: result.literatureReview },
      tokens_used: result.tokensUsed,
      status: 'completed',
      processing_time_ms: processingTime,
    });

    await updateUsageAnalytics(userId, result.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: result,
      processingTimeMs: processingTime,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/research/research-plan
 * Generate research plan
 */
router.post('/research/research-plan', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const userId = req.userId;
    const { researchGoal } = req.body;

    if (!researchGoal || typeof researchGoal !== 'string' || researchGoal.trim().length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Research goal is required',
      });
    }

    const startTime = Date.now();
    let result;
    let errorMessage = null;

    try {
      result = await generateResearchPlan(researchGoal.trim());
    } catch (error) {
      console.error('Research plan generation error:', error);
      errorMessage = error.message;

      await supabase.from('research_tool_usage').insert({
        user_id: userId,
        tool_type: 'research_plan_generator',
        input_data: { researchGoal: researchGoal.trim() },
        status: 'failed',
        error_message: errorMessage,
        processing_time_ms: Date.now() - startTime,
      });

      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    await supabase.from('research_tool_usage').insert({
      user_id: userId,
      tool_type: 'research_plan_generator',
      input_data: { researchGoal: researchGoal.trim() },
      output_data: { researchPlan: result.researchPlan },
      tokens_used: result.tokensUsed,
      status: 'completed',
      processing_time_ms: processingTime,
    });

    await updateUsageAnalytics(userId, result.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: result,
      processingTimeMs: processingTime,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/research/abstract-analysis
 * Analyze draft abstract: structure check, clarity tips, keyword suggestions
 */
router.post('/research/abstract-analysis', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured.',
      });
    }

    const userId = req.userId;
    const { abstract } = req.body || {};
    if (!abstract || !String(abstract).trim()) {
      return res.status(400).json({
        success: false,
        error: 'abstract is required',
      });
    }

    const startTime = Date.now();
    let result;
    let errorMessage = null;

    try {
      result = await analyzeAbstract(String(abstract).trim());
    } catch (error) {
      console.error('Abstract analysis error:', error);
      errorMessage = error.message;
      return res.status(500).json({
        success: false,
        error: errorMessage,
      });
    }

    const processingTime = Date.now() - startTime;

    res.json({
      success: true,
      data: {
        structureCheck: result.structureCheck,
        tokensUsed: result.tokensUsed,
      },
      processingTimeMs: processingTime,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/ai/research/usage-history
 * Get user's research tool usage history
 */
router.get('/research/usage-history', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { limit = 50, offset = 0, toolType } = req.query;

    let query = supabase
      .from('research_tool_usage')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (toolType) {
      query = query.eq('tool_type', toolType);
    }

    const { data: usage, error } = await query;

    if (error) { throw error; }

    res.json({
      success: true,
      data: usage || [],
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/ai/usage/analytics
 * Get AI usage analytics for the current user
 */
router.get('/usage/analytics', authenticateToken, async (req, res, next) => {
  try {
    const userId = req.userId;
    const { days = 30 } = req.query;

    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(days));

    const { data: analytics, error } = await supabase
      .from('ai_usage_analytics')
      .select('*')
      .eq('user_id', userId)
      .gte('date', startDate.toISOString().split('T')[0])
      .order('date', { ascending: false });

    if (error) { throw error; }

    res.json({
      success: true,
      data: analytics || [],
    });
  } catch (error) {
    next(error);
  }
});

// =====================================================
// Helper Functions
// =====================================================

/**
 * Update usage analytics for a user
 */
async function updateUsageAnalytics(userId, tokensUsed, type) {
  try {
    const today = new Date().toISOString().split('T')[0];

    // Get or create today's analytics record
    const { data: existing, error: fetchError } = await supabase
      .from('ai_usage_analytics')
      .select('*')
      .eq('user_id', userId)
      .eq('date', today)
      .single();

    if (fetchError && fetchError.code !== 'PGRST116') {
      console.error('Error fetching analytics:', fetchError);
      return;
    }

    const updateData = {
      total_requests: (existing?.total_requests || 0) + 1,
      total_tokens_used: (existing?.total_tokens_used || 0) + tokensUsed,
    };

    if (type === 'chat') {
      updateData.chat_messages_count = (existing?.chat_messages_count || 0) + 1;
    } else if (type === 'research_tool') {
      updateData.research_tools_count = (existing?.research_tools_count || 0) + 1;
    }

    if (existing) {
      // Update existing record
      await supabase
        .from('ai_usage_analytics')
        .update(updateData)
        .eq('user_id', userId)
        .eq('date', today);
    } else {
      // Create new record
      await supabase.from('ai_usage_analytics').insert({
        user_id: userId,
        date: today,
        ...updateData,
      });
    }
  } catch (error) {
    console.error('Error updating usage analytics:', error);
    // Don't throw - analytics failure shouldn't break the main request
  }
}

// =====================================================
// Mock Viva Routes
// =====================================================

/**
 * POST /api/ai/mock-viva/generate-questions
 * Generate viva questions based on research topic and difficulty
 */
router.post('/mock-viva/generate-questions', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const { researchTopic, difficulty } = req.body;

    if (!researchTopic || !difficulty) {
      return res.status(400).json({
        success: false,
        error: 'Research topic and difficulty are required',
      });
    }

    // Determine question count based on difficulty
    const questionCounts = {
      easy: 5,
      moderate: 7,
      difficult: 10,
    };

    const questionCount = questionCounts[difficulty] || 5;

    // Generate questions using OpenAI
    const systemPrompt = `You are an expert PhD viva examiner. Generate ${questionCount} thoughtful, open-ended viva questions for a PhD candidate researching "${researchTopic}". 
    
The difficulty level is: ${difficulty}.

For ${difficulty} difficulty:
- Easy: Focus on fundamental understanding, basic methodology, and key concepts
- Moderate: Include critical analysis, methodology justification, and literature knowledge
- Difficult: Challenge with advanced concepts, theoretical implications, limitations, and future research directions

Return a JSON array of questions in this exact format:
[
  {
    "id": 1,
    "question": "Your question here",
    "category": "methodology|theory|literature|analysis|future"
  }
]

Make questions relevant, thought-provoking, and appropriate for the difficulty level.`;

    const response = await generateChatCompletion(
      [{ role: 'user', content: systemPrompt }],
      {
        model: 'gpt-4',
        temperature: 0.8,
        max_tokens: 2000,
      },
    );

    // Parse the JSON response
    let questions;
    try {
      // Extract JSON from response
      const jsonMatch = response.content.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        questions = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON array found in response');
      }
    } catch (parseError) {
      console.error('Failed to parse questions:', parseError);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate questions in the correct format',
      });
    }

    // Update usage analytics
    await updateUsageAnalytics(req.userId, response.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: {
        questions,
        researchTopic,
        difficulty,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/ai/mock-viva/evaluate-answers
 * Evaluate user answers and provide personalized feedback
 */
router.post('/mock-viva/evaluate-answers', authenticateToken, async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const { researchTopic, difficulty, questions, answers } = req.body;

    if (!researchTopic || !difficulty || !questions || !answers) {
      return res.status(400).json({
        success: false,
        error: 'Research topic, difficulty, questions, and answers are required',
      });
    }

    // Format Q&A for evaluation
    const qaText = questions
      .map((q, idx) => {
        const answer = answers[q.id] || 'No answer provided';
        return `Question ${idx + 1}: ${q.question}\nCandidate's Answer: ${answer}\n`;
      })
      .join('\n');

    const systemPrompt = `You are an expert PhD viva examiner evaluating a candidate's responses on the topic: "${researchTopic}".

The viva was at ${difficulty} difficulty level.

Here are the questions and the candidate's answers:

${qaText}

Please provide a comprehensive evaluation with:

1. **Overall Performance Score** (0-100): A numerical score reflecting overall quality
2. **Strengths**: 2-3 specific strengths demonstrated
3. **Areas for Improvement**: 2-3 specific areas needing work
4. **Question-by-Question Feedback**: Brief feedback for each answer
5. **Recommendations**: Concrete steps to improve viva performance

Return your evaluation in this JSON format:
{
  "overallScore": 85,
  "strengths": ["strength 1", "strength 2"],
  "improvements": ["area 1", "area 2"],
  "questionFeedback": [
    {
      "questionId": 1,
      "feedback": "feedback text",
      "score": 8
    }
  ],
  "recommendations": ["recommendation 1", "recommendation 2"],
  "summary": "A brief overall summary of performance"
}

Be constructive, specific, and helpful in your feedback.`;

    const response = await generateChatCompletion(
      [{ role: 'user', content: systemPrompt }],
      {
        model: 'gpt-4',
        temperature: 0.7,
        max_tokens: 3000,
      },
    );

    // Parse the JSON response
    let evaluation;
    try {
      // Extract JSON from response
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        evaluation = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON object found in response');
      }
    } catch (parseError) {
      console.error('Failed to parse evaluation:', parseError);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate evaluation in the correct format',
      });
    }

    // Save assessment to database
    try {
      await supabase.from('mock_viva_assessments').insert({
        user_id: req.userId,
        research_topic: researchTopic,
        difficulty,
        overall_score: evaluation.overallScore || 0,
        question_count: questions.length,
        strengths: evaluation.strengths || [],
        improvements: evaluation.improvements || [],
        recommendations: evaluation.recommendations || [],
        question_feedback: evaluation.questionFeedback || [],
        summary: evaluation.summary || '',
      });
    } catch (saveErr) {
      console.error('Failed to save mock viva assessment:', saveErr);
      // Don't block the response if save fails
    }

    // Update usage analytics
    await updateUsageAnalytics(req.userId, response.tokensUsed, 'research_tool');

    res.json({
      success: true,
      data: evaluation,
    });
  } catch (error) {
    next(error);
  }
});

/**
 * GET /api/ai/mock-viva/assessments
 * Get past mock viva assessments for the authenticated user
 */
router.get('/mock-viva/assessments', authenticateToken, async (req, res, next) => {
  try {
    const { data, error } = await supabase
      .from('mock_viva_assessments')
      .select('id, research_topic, difficulty, overall_score, question_count, summary, created_at')
      .eq('user_id', req.userId)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Fetch assessments error:', error);
      return res.status(500).json({ success: false, error: 'Failed to fetch assessments' });
    }

    res.json({
      success: true,
      data: data || [],
    });
  } catch (error) {
    next(error);
  }
});

// =====================================================
// Docx to LaTeX (AI conversion)
// =====================================================

/**
 * POST /api/ai/docx2latex
 * Upload a .docx file and get back LaTeX converted by AI.
 */
router.post('/docx2latex', authenticateToken, docxUpload.single('file'), async (req, res, next) => {
  try {
    if (!isOpenAIConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'AI service is not configured. Please contact support.',
      });
    }

    const file = req.file;
    if (!file || !file.buffer) {
      return res.status(400).json({
        success: false,
        error: 'No file uploaded. Send a .docx file using form field "file".',
      });
    }

    const { value: html, messages } = await mammoth.convertToHtml({ buffer: file.buffer });
    const contentToConvert = (html && html.trim()) || (messages.length && messages.map(m => m.message).join('\n')) || 'No content extracted from document.';
    const { latex, tokensUsed } = await convertContentToLatex(contentToConvert);

    res.json({
      success: true,
      data: {
        latex,
        tokensUsed,
        filename: file.originalname || 'document.docx',
      },
    });
  } catch (err) {
    if (err.message && err.message.includes('Only .docx')) {
      return res.status(400).json({ success: false, error: err.message });
    }
    next(err);
  }
});

module.exports = router;

