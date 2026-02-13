/**
 * OpenAI Service for MentorEDGE
 * Handles all OpenAI API interactions with secure key management and error handling
 */

const OpenAI = require('openai');

// Initialize OpenAI client
let openaiClient = null;

/**
 * Initialize OpenAI client with API key from environment variables
 */
function initializeOpenAI() {
  if (!process.env.OPENAI_API_KEY) {
    console.warn('⚠️  OPENAI_API_KEY not set in environment variables');
    return null;
  }

  if (!openaiClient) {
    openaiClient = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
    console.log('✅ OpenAI client initialized');
  }

  return openaiClient;
}

/**
 * Get OpenAI client instance (lazy initialization)
 */
function getOpenAIClient() {
  if (!openaiClient) {
    return initializeOpenAI();
  }
  return openaiClient;
}

/**
 * Check if OpenAI is configured
 */
function isOpenAIConfigured() {
  return !!process.env.OPENAI_API_KEY;
}

/**
 * Generate chat completion with context management
 * @param {Array} messages - Array of message objects with role and content
 * @param {Object} options - Additional options (model, temperature, max_tokens, etc.)
 * @returns {Promise<Object>} - Response with content and usage
 */
async function generateChatCompletion(messages, options = {}) {
  const client = getOpenAIClient();

  if (!client) {
    throw new Error('OpenAI API key not configured');
  }

  const {
    model = 'gpt-4',
    temperature = 0.7,
    max_tokens = 2000,
    ...otherOptions
  } = options;

  try {
    const response = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens,
      ...otherOptions,
    });

    const assistantMessage = response.choices[0]?.message;
    const usage = response.usage;

    return {
      content: assistantMessage?.content || '',
      role: assistantMessage?.role || 'assistant',
      finishReason: response.choices[0]?.finish_reason,
      tokensUsed: usage?.total_tokens || 0,
      promptTokens: usage?.prompt_tokens || 0,
      completionTokens: usage?.completion_tokens || 0,
    };
  } catch (error) {
    console.error('❌ OpenAI API Error:', error.message);

    // Handle specific OpenAI API errors
    if (error.status === 401) {
      throw new Error('Invalid OpenAI API key');
    } else if (error.status === 429) {
      throw new Error('OpenAI API rate limit exceeded. Please try again later.');
    } else if (error.status === 500 || error.status === 503) {
      throw new Error('OpenAI API service is currently unavailable. Please try again later.');
    } else if (error.code === 'insufficient_quota') {
      throw new Error('OpenAI API quota exceeded. Please check your account.');
    }

    throw new Error(`OpenAI API error: ${error.message}`);
  }
}

/**
 * Generate AI response for academic/research query
 * @param {string} query - User's query
 * @param {Array} conversationHistory - Previous messages in the conversation
 * @returns {Promise<Object>} - Response with content and usage
 */
function generateAcademicResponse(query, conversationHistory = []) {
  const systemPrompt = `You are an AI academic and research assistant for MentorEDGE, a platform connecting students, scholars, and mentors in academia.

Your role is to:
- Provide clear, accurate, and helpful answers to academic and research questions
- Guide users in their research journey
- Offer suggestions for research methodology, literature review, and academic writing
- Support students and scholars with academic queries
- Maintain a professional, supportive, and encouraging tone

Guidelines:
- Be concise but thorough in your responses
- Cite sources when possible or suggest where to find relevant information
- If you're uncertain about something, acknowledge it
- Focus on academic rigor and best practices
- Support users at all levels (undergraduate to postdoctoral)`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...conversationHistory,
    { role: 'user', content: query },
  ];

  return generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.7,
    max_tokens: 2000,
  });
}

/**
 * Validate research topic
 * @param {string} topic - Research topic to validate
 * @returns {Promise<Object>} - Validation results with feedback
 */
async function validateResearchTopic(topic) {
  const prompt = `Analyze the following research topic and provide structured feedback:

Topic: "${topic}"

Please evaluate the topic on the following criteria:
1. Clarity: Is the topic clearly stated and understandable?
2. Scope: Is the scope appropriate (not too broad, not too narrow)?
3. Relevance: Is the topic relevant and significant in its field?
4. Feasibility: Is the topic researchable and achievable?
5. Originality: Does the topic contribute something new to the field?

Provide:
- Overall assessment (score 1-10)
- Strengths of the topic
- Areas for improvement
- Specific suggestions for refinement
- Recommended scope adjustments if needed

Format your response as a structured analysis.`;

  const messages = [{ role: 'user', content: prompt }];

  const response = await generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.5,
    max_tokens: 1500,
  });

  return {
    topic,
    analysis: response.content,
    tokensUsed: response.tokensUsed,
  };
}

/**
 * Generate research hypotheses
 * @param {string} researchArea - Research area or domain
 * @returns {Promise<Object>} - Generated hypotheses
 */
async function generateHypotheses(researchArea) {
  const prompt = `Based on the following research area, generate 3-5 well-formed research hypotheses:

Research Area: "${researchArea}"

For each hypothesis, provide:
1. The hypothesis statement (clear and testable)
2. Brief justification (why this hypothesis is relevant)
3. Potential research approach (how it could be tested)
4. Expected significance (why testing this matters)

Ensure hypotheses are:
- Specific and measurable
- Testable through research methods
- Relevant to the research area
- Potentially significant contributions

Format your response clearly with numbered hypotheses.`;

  const messages = [{ role: 'user', content: prompt }];

  const response = await generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.8,
    max_tokens: 2000,
  });

  return {
    researchArea,
    hypotheses: response.content,
    tokensUsed: response.tokensUsed,
  };
}

/**
 * Generate literature review suggestions
 * @param {string} topic - Research topic
 * @param {number} numPapers - Number of key papers to suggest (default: 5-10)
 * @returns {Promise<Object>} - Literature review suggestions
 */
async function generateLiteratureReview(topic, numPapers = 10) {
  const prompt = `Provide a literature review summary and key paper suggestions for the following research topic:

Topic: "${topic}"

Please provide:
1. A brief summary of the current state of research in this area
2. Key themes and trends in recent literature
3. A list of ${numPapers} important papers (with suggested search terms/keywords if exact papers cannot be identified)
4. Key authors/researchers in this field
5. Prominent journals/conferences where relevant work is published
6. Research gaps or areas needing more investigation

Format your response clearly and provide actionable search strategies for finding relevant literature.`;

  const messages = [{ role: 'user', content: prompt }];

  const response = await generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.6,
    max_tokens: 2500,
  });

  return {
    topic,
    literatureReview: response.content,
    tokensUsed: response.tokensUsed,
  };
}

/**
 * Generate research plan
 * @param {string} researchGoal - Research goal or objective
 * @returns {Promise<Object>} - Research plan outline
 */
async function generateResearchPlan(researchGoal) {
  const prompt = `Create a comprehensive step-by-step research plan for the following research goal:

Research Goal: "${researchGoal}"

Please provide a detailed research plan that includes:

1. Research Objectives (3-5 specific objectives)
2. Research Questions (2-4 key questions)
3. Methodology Overview (research design and approach)
4. Timeline/Schedule (with major milestones)
5. Data Collection Methods (if applicable)
6. Analysis Plan (how data/evidence will be analyzed)
7. Expected Outcomes
8. Potential Challenges and Mitigation Strategies
9. Resources Needed (tools, access, collaborations, etc.)

Make the plan practical, actionable, and suitable for academic research.`;

  const messages = [{ role: 'user', content: prompt }];

  const response = await generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.6,
    max_tokens: 3000,
  });

  return {
    researchGoal,
    researchPlan: response.content,
    tokensUsed: response.tokensUsed,
  };
}

/**
 * Analyze abstract: structure check, clarity tips, keyword suggestions
 * @param {string} abstract - Draft abstract text
 * @returns {Promise<Object>} - Analysis with structureCheck, clarityTips, keywords
 */
async function analyzeAbstract(abstract) {
  const prompt = `You are an academic writing advisor. Analyze the following draft abstract for a research paper or thesis.

Abstract:
"""
${abstract}
"""

Provide a structured analysis in the following sections (use clear headings):

1. **Structure check**: Does it follow a clear flow (e.g. purpose → methods → results → implications)? What is missing or could be reordered?

2. **Clarity tips**: Specific suggestions to improve clarity, conciseness, and academic tone. Point out vague phrases or jargon.

3. **Keyword suggestions**: Suggest 5–8 keywords or key phrases that could help with discoverability and indexing (for search engines and databases).

Keep the response concise and actionable. Use bullet points where helpful.`;

  const messages = [{ role: 'user', content: prompt }];

  const response = await generateChatCompletion(messages, {
    model: 'gpt-4',
    temperature: 0.5,
    max_tokens: 1500,
  });

  return {
    structureCheck: response.content,
    tokensUsed: response.tokensUsed,
  };
}

/**
 * Convert document content (HTML or plain text from Word) to LaTeX using AI.
 * Preserves structure: sections, headings, lists, bold/italic, tables where possible.
 * @param {string} content - HTML or plain text extracted from a Word document
 * @returns {Promise<{ latex: string, tokensUsed: number }>}
 */
async function convertContentToLatex(content) {
  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    throw new Error('Content is required for conversion');
  }

  const systemPrompt = `You are an expert at converting Word document content to LaTeX. Your task is to convert the given document content (HTML or plain text) into a complete, compilable LaTeX document that runs in Overleaf or any standard LaTeX compiler.

Rules:
- Output a FULL LaTeX document: start with \\documentclass, include a minimal preamble, then \\begin{document} ... \\end{document}. The output must compile as-is (e.g. when pasted into Overleaf main.tex).
- Use \\documentclass[11pt]{article} and a minimal preamble, e.g. \\usepackage[utf8]{inputenc}, \\usepackage[T1]{fontenc}, \\usepackage{geometry}, \\usepackage{enumitem} for lists. Add \\usepackage{booktabs} only if the content has tables.
- Preserve document structure: \\section{}, \\subsection{}, \\subsubsection{} for headings; \\textbf{}, \\textit{} for bold/italic; \\begin{itemize}...\\end{itemize} or \\begin{enumerate}...\\end{enumerate} for lists; \\begin{tabular} or table for tables when structure is clear.
- Escape special LaTeX characters in plain text: \\# \\$ \\% \\& \\_ \\{ \\} \\textasciitilde \\textasciicircum and backslash as \\textbackslash where needed.
- Output ONLY the LaTeX source code. No markdown code fences, no explanations before or after.
- Keep equations as-is if already in LaTeX; otherwise convert simple math to $...$ or \\[...\\].`;

  const userMessage = `Convert the following document content to a complete, compilable LaTeX document (include \\documentclass, preamble, \\begin{document} and \\end{document}). Output only the LaTeX code.\n\n${content.slice(0, 120000)}`;

  const response = await generateChatCompletion(
    [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage },
    ],
    { model: 'gpt-4', temperature: 0.3, max_tokens: 4000 }
  );

  let latex = (response.content || '').trim();
  // Strip markdown code block if present
  if (latex.startsWith('```')) {
    latex = latex.replace(/^```(?:latex|tex)?\s*\n?/, '').replace(/\n?```\s*$/, '');
  }
  return {
    latex: latex.trim(),
    tokensUsed: response.tokensUsed || 0,
  };
}

module.exports = {
  initializeOpenAI,
  getOpenAIClient,
  isOpenAIConfigured,
  generateChatCompletion,
  generateAcademicResponse,
  validateResearchTopic,
  generateHypotheses,
  generateLiteratureReview,
  generateResearchPlan,
  analyzeAbstract,
  convertContentToLatex,
};

