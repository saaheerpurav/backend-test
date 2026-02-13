const express = require('express');
const router = express.Router();
const multer = require('multer');
const { supabase } = require('../config/supabase');
const { requireRole, authenticateToken } = require('../middleware/auth');

// File upload configuration
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10MB limit
    },
    fileFilter: (req, file, cb) => {
        const allowedTypes = [
            'image/jpeg', 'image/png', 'image/gif', 'image/webp',
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Invalid file type. Allowed: JPG, PNG, GIF, WebP, PDF, DOC, DOCX'));
        }
    },
});

// Constants
const MAX_RESPONSES_DEFAULT = 5;
const URGENT_THRESHOLD_HOURS = 24;

/**
 * @swagger
 * components:
 *   schemas:
 *     Question:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         asker_id:
 *           type: string
 *           format: uuid
 *         title:
 *           type: string
 *         body:
 *           type: string
 *         category:
 *           type: string
 *         priority:
 *           type: string
 *           enum: [normal, urgent]
 *         status:
 *           type: string
 *           enum: [pending, answered, closed]
 *         answer_count:
 *           type: integer
 *         created_at:
 *           type: string
 *           format: date-time
 *     Answer:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *         question_id:
 *           type: string
 *           format: uuid
 *         guide_id:
 *           type: string
 *           format: uuid
 *         body:
 *           type: string
 *         created_at:
 *           type: string
 *           format: date-time
 */

/**
 * Helper: Check if question is auto-urgent (pending for 24+ hours)
 */
const isAutoUrgent = (question) => {
    if (question.status !== 'pending') { return false; }
    const createdAt = new Date(question.created_at);
    const now = new Date();
    const hoursDiff = (now - createdAt) / (1000 * 60 * 60);
    return hoursDiff >= URGENT_THRESHOLD_HOURS;
};

/**
 * Helper: Add computed fields to question
 */
const enrichQuestion = (question) => {
    const effectivePriority = question.priority === 'urgent' || isAutoUrgent(question)
        ? 'urgent'
        : 'normal';
    return {
        ...question,
        effective_priority: effectivePriority,
    };
};

// ============================================
// FILE UPLOAD ENDPOINTS
// ============================================

/**
 * @swagger
 * /api/qa/upload:
 *   post:
 *     summary: Upload a file attachment for Q&A
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: File uploaded successfully
 */
router.post('/upload', authenticateToken, upload.single('file'), async (req, res) => {
    try {
        const userId = req.userId;
        const file = req.file;

        if (!file) {
            return res.status(400).json({ success: false, error: 'No file provided' });
        }

        // Generate unique filename
        const timestamp = Date.now();
        const ext = file.originalname.split('.').pop();
        const filename = `qa-attachments/${userId}/${timestamp}-${Math.random().toString(36).substring(7)}.${ext}`;

        // Upload to Supabase Storage
        const { data: _data, error } = await supabase.storage
            .from('attachments')
            .upload(filename, file.buffer, {
                contentType: file.mimetype,
                upsert: false,
            });

        if (error) {
            console.error('Storage upload error:', error);
            return res.status(500).json({ success: false, error: 'Failed to upload file' });
        }

        // Get public URL
        const { data: urlData } = supabase.storage
            .from('attachments')
            .getPublicUrl(filename);

        res.json({
            success: true,
            data: {
                id: timestamp.toString(),
                name: file.originalname,
                type: file.mimetype,
                size: file.size,
                url: urlData.publicUrl,
            },
        });
    } catch (err) {
        console.error('POST /api/qa/upload error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

// ============================================
// QUESTION ENDPOINTS
// ============================================

/**
 * @swagger
 * /api/qa/questions:
 *   post:
 *     summary: Post a new question (scholars only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - body
 *             properties:
 *               title:
 *                 type: string
 *               body:
 *                 type: string
 *               category:
 *                 type: string
 *               priority:
 *                 type: string
 *                 enum: [normal, urgent]
 *     responses:
 *       201:
 *         description: Question created successfully
 *       403:
 *         description: Only scholars can post questions
 */
router.post('/questions', requireRole(['scholar']), async (req, res) => {
    try {
        const userId = req.userId;
        const { title, body, category, priority = 'normal' } = req.body;

        if (!body || body.trim().length === 0) {
            return res.status(400).json({
                success: false,
                error: 'Question body is required',
            });
        }

        const { data: question, error } = await supabase
            .from('qa_questions')
            .insert({
                asker_id: userId,
                title: title?.trim() || null,
                body: body.trim(),
                category: category || null,
                priority: ['normal', 'urgent'].includes(priority) ? priority : 'normal',
                status: 'pending',
                max_responses: MAX_RESPONSES_DEFAULT,
            })
            .select()
            .single();

        if (error) {
            console.error('Error creating question:', error);
            return res.status(500).json({ success: false, error: error.message });
        }

        res.status(201).json({
            success: true,
            data: enrichQuestion(question),
        });
    } catch (err) {
        console.error('POST /api/qa/questions error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/questions:
 *   get:
 *     summary: List questions (scholars see own, guides see all)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [pending, answered, all]
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [urgent, normal, all]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: List of questions
 */
router.get('/questions', async (req, res) => {
    try {
        const userId = req.userId;
        const userRole = req.userRole;
        const { status, priority, page = 1, limit = 20 } = req.query;

        const offset = (parseInt(page) - 1) * parseInt(limit);

        // First, get questions without joins
        let query = supabase
            .from('qa_questions')
            .select('*', { count: 'exact' })
            .order('created_at', { ascending: false })
            .range(offset, offset + parseInt(limit) - 1);

        // Role-based filtering: scholars see only their own, guides see all
        if (userRole !== 'guide') {
            query = query.eq('asker_id', userId);
        }

        // Status filtering
        if (status && status !== 'all') {
            query = query.eq('status', status);
        }

        // Priority filtering (for manual priority only, auto-urgent computed client-side)
        if (priority && priority !== 'all' && priority !== 'urgent') {
            query = query.eq('priority', priority);
        }

        const { data: questions, error, count } = await query;

        if (error) {
            console.error('Error fetching questions:', error);
            return res.status(500).json({ success: false, error: error.message });
        }

        // Get answer counts for each question AND check if current guide answered
        const questionIds = questions.map(q => q.id);
        const { data: answers } = await supabase
            .from('qa_answers')
            .select('question_id, guide_id')
            .in('question_id', questionIds)
            .is('deleted_at', null);

        // Count answers per question and track if current guide answered
        const answerCountMap = {};
        const currentGuideAnsweredMap = {};
        if (answers) {
            answers.forEach(a => {
                answerCountMap[a.question_id] = (answerCountMap[a.question_id] || 0) + 1;
                if (a.guide_id === userId) {
                    currentGuideAnsweredMap[a.question_id] = true;
                }
            });
        }

        // Get asker info with names from scholar_profiles
        const askerIds = [...new Set(questions.map(q => q.asker_id))];
        const { data: askers } = await supabase
            .from('users')
            .select('id, name, email, phone_number, role')
            .in('id', askerIds);

        // Get scholar profile names
        const { data: scholarProfiles } = await supabase
            .from('scholar_profiles')
            .select('user_id, full_name')
            .in('user_id', askerIds);

        const scholarProfileMap = {};
        if (scholarProfiles) {
            scholarProfiles.forEach(p => {
                scholarProfileMap[p.user_id] = p;
            });
        }

        const askerMap = {};
        if (askers) {
            askers.forEach(a => {
                // Merge user data with profile data
                const profile = scholarProfileMap[a.id];
                askerMap[a.id] = {
                    ...a,
                    full_name: profile?.full_name || a.name || null,
                };
            });
        }

        // Enrich with computed fields
        let enrichedQuestions = questions.map((q) => ({
            ...enrichQuestion(q),
            answer_count: answerCountMap[q.id] || 0,
            has_current_guide_answered: !!currentGuideAnsweredMap[q.id],
            asker: askerMap[q.asker_id] || null,
            is_auto_urgent: isAutoUrgent(q),
        }));

        // If filtering for urgent, include both manual and auto-urgent
        if (priority === 'urgent') {
            enrichedQuestions = enrichedQuestions.filter(
                (q) => q.effective_priority === 'urgent',
            );
        }

        res.json({
            success: true,
            data: enrichedQuestions,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: count,
                totalPages: Math.ceil(count / parseInt(limit)),
            },
        });
    } catch (err) {
        console.error('GET /api/qa/questions error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/questions/{id}:
 *   get:
 *     summary: Get question details with answers
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Question with answers
 *       403:
 *         description: Access denied
 *       404:
 *         description: Question not found
 */
router.get('/questions/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const userRole = req.userRole;
        const questionId = req.params.id;

        // Get question
        const { data: question, error } = await supabase
            .from('qa_questions')
            .select('*')
            .eq('id', questionId)
            .single();

        if (error || !question) {
            return res.status(404).json({ success: false, error: 'Question not found' });
        }

        // Access control: asker or any guide
        if (question.asker_id !== userId && userRole !== 'guide') {
            return res.status(403).json({ success: false, error: 'Access denied' });
        }

        // Get asker info with scholar profile name
        const { data: asker } = await supabase
            .from('users')
            .select('id, name, email, phone_number, role')
            .eq('id', question.asker_id)
            .single();

        // Get scholar profile for asker's full name
        const { data: askerProfile } = await supabase
            .from('scholar_profiles')
            .select('full_name')
            .eq('user_id', question.asker_id)
            .single();

        const enrichedAsker = asker ? {
            ...asker,
            full_name: askerProfile?.full_name || asker.name || null,
        } : null;

        // Get answers
        const { data: answers } = await supabase
            .from('qa_answers')
            .select('*')
            .eq('question_id', questionId)
            .is('deleted_at', null)
            .order('created_at', { ascending: true });

        // Get guide info for each answer
        let enrichedAnswers = [];
        if (answers && answers.length > 0) {
            const guideIds = [...new Set(answers.map(a => a.guide_id))];
            const { data: guides } = await supabase
                .from('users')
                .select('id, name, email, phone_number')
                .in('id', guideIds);

            // Get guide profiles for full names
            const { data: guideProfiles } = await supabase
                .from('guide_profiles')
                .select('user_id, full_name')
                .in('user_id', guideIds);

            const guideProfileMap = {};
            if (guideProfiles) {
                guideProfiles.forEach(p => {
                    guideProfileMap[p.user_id] = p;
                });
            }

            const guideMap = {};
            if (guides) {
                guides.forEach(g => {
                    const profile = guideProfileMap[g.id];
                    guideMap[g.id] = {
                        ...g,
                        full_name: profile?.full_name || g.name || null,
                    };
                });
            }

            enrichedAnswers = answers.map(a => ({
                ...a,
                guide: guideMap[a.guide_id] || null,
                is_current_guide_answer: a.guide_id === userId,
            }));
        }

        res.json({
            success: true,
            data: {
                ...enrichQuestion(question),
                asker: enrichedAsker,
                answers: enrichedAnswers,
                answer_count: enrichedAnswers.length,
                current_user_id: userId,
            },
        });
    } catch (err) {
        console.error('GET /api/qa/questions/:id error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/questions/{id}:
 *   put:
 *     summary: Update question (asker only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               body:
 *                 type: string
 *               category:
 *                 type: string
 *               priority:
 *                 type: string
 *                 enum: [normal, urgent]
 *     responses:
 *       200:
 *         description: Question updated
 *       403:
 *         description: Only asker can update
 */
router.put('/questions/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const questionId = req.params.id;
        const { title, body, category, priority } = req.body;

        // Check ownership
        const { data: existing, error: fetchError } = await supabase
            .from('qa_questions')
            .select('asker_id')
            .eq('id', questionId)
            .single();

        if (fetchError || !existing) {
            return res.status(404).json({ success: false, error: 'Question not found' });
        }

        if (existing.asker_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the question author can edit' });
        }

        const updateData = { updated_at: new Date().toISOString() };
        if (title !== undefined) { updateData.title = title?.trim() || null; }
        if (body !== undefined) { updateData.body = body.trim(); }
        if (category !== undefined) { updateData.category = category; }
        if (priority !== undefined && ['normal', 'urgent'].includes(priority)) {
            updateData.priority = priority;
        }

        const { data: updated, error } = await supabase
            .from('qa_questions')
            .update(updateData)
            .eq('id', questionId)
            .select()
            .single();

        if (error) {
            return res.status(500).json({ success: false, error: error.message });
        }

        res.json({ success: true, data: enrichQuestion(updated) });
    } catch (err) {
        console.error('PUT /api/qa/questions/:id error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/questions/{id}:
 *   delete:
 *     summary: Close/delete question (asker only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Question closed
 *       403:
 *         description: Only asker can close
 */
router.delete('/questions/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const questionId = req.params.id;

        // Check ownership
        const { data: existing, error: fetchError } = await supabase
            .from('qa_questions')
            .select('asker_id')
            .eq('id', questionId)
            .single();

        if (fetchError || !existing) {
            return res.status(404).json({ success: false, error: 'Question not found' });
        }

        if (existing.asker_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the question author can close' });
        }

        // Soft close by setting status to 'closed'
        const { error } = await supabase
            .from('qa_questions')
            .update({ status: 'closed', updated_at: new Date().toISOString() })
            .eq('id', questionId);

        if (error) {
            return res.status(500).json({ success: false, error: error.message });
        }

        res.json({ success: true, message: 'Question closed successfully' });
    } catch (err) {
        console.error('DELETE /api/qa/questions/:id error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

// ============================================
// ANSWER ENDPOINTS
// ============================================

/**
 * @swagger
 * /api/qa/questions/{id}/answers:
 *   post:
 *     summary: Post an answer to a question (guides only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - body
 *             properties:
 *               body:
 *                 type: string
 *     responses:
 *       201:
 *         description: Answer posted successfully
 *       400:
 *         description: Max responses reached or already answered
 *       403:
 *         description: Only guides can answer
 */
router.post('/questions/:id/answers', requireRole(['guide']), async (req, res) => {
    try {
        const userId = req.userId;
        const questionId = req.params.id;
        const { body } = req.body;

        if (!body || body.trim().length === 0) {
            return res.status(400).json({
                success: false,
                error: 'Answer body is required',
            });
        }

        // Fetch question to check status and max_responses
        const { data: question, error: qError } = await supabase
            .from('qa_questions')
            .select('id, status, max_responses')
            .eq('id', questionId)
            .single();

        if (qError || !question) {
            return res.status(404).json({ success: false, error: 'Question not found' });
        }

        if (question.status === 'closed') {
            return res.status(400).json({ success: false, error: 'Question is closed' });
        }

        // Count existing answers (excluding deleted)
        const { count: answerCount } = await supabase
            .from('qa_answers')
            .select('*', { count: 'exact', head: true })
            .eq('question_id', questionId)
            .is('deleted_at', null);

        const maxResponses = question.max_responses || MAX_RESPONSES_DEFAULT;
        if (answerCount >= maxResponses) {
            return res.status(400).json({
                success: false,
                error: `Maximum responses (${maxResponses}) reached for this question`,
            });
        }

        // Check if this guide already answered
        const { data: existingAnswer } = await supabase
            .from('qa_answers')
            .select('id')
            .eq('question_id', questionId)
            .eq('guide_id', userId)
            .is('deleted_at', null)
            .single();

        if (existingAnswer) {
            return res.status(400).json({
                success: false,
                error: 'You have already answered this question',
            });
        }

        // Insert answer with attachments
        const { data: answer, error: insertError } = await supabase
            .from('qa_answers')
            .insert({
                question_id: questionId,
                guide_id: userId,
                body: body.trim(),
                attachments: req.body.attachments || [],
            })
            .select('*')
            .single();

        if (insertError) {
            console.error('Error creating answer:', insertError);
            return res.status(500).json({ success: false, error: insertError.message });
        }

        // Get guide info
        const { data: guide } = await supabase
            .from('users')
            .select('id, name, email, phone_number')
            .eq('id', userId)
            .single();

        // Update question status to 'answered' if first answer
        if (answerCount === 0) {
            await supabase
                .from('qa_questions')
                .update({ status: 'answered', updated_at: new Date().toISOString() })
                .eq('id', questionId);
        }

        res.status(201).json({
            success: true,
            data: { ...answer, guide },
        });
    } catch (err) {
        console.error('POST /api/qa/questions/:id/answers error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/answers/{id}:
 *   put:
 *     summary: Edit an answer (author only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - body
 *             properties:
 *               body:
 *                 type: string
 *     responses:
 *       200:
 *         description: Answer updated
 *       403:
 *         description: Only author can edit
 */
router.put('/answers/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const answerId = req.params.id;
        const { body } = req.body;

        if (!body || body.trim().length === 0) {
            return res.status(400).json({
                success: false,
                error: 'Answer body is required',
            });
        }

        // Check ownership
        const { data: existing, error: fetchError } = await supabase
            .from('qa_answers')
            .select('guide_id')
            .eq('id', answerId)
            .single();

        if (fetchError || !existing) {
            return res.status(404).json({ success: false, error: 'Answer not found' });
        }

        if (existing.guide_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the answer author can edit' });
        }

        // Build update object
        const updateData = {
            body: body.trim(),
            edited_at: new Date().toISOString(),
        };

        // Include attachments if provided
        if (req.body.attachments !== undefined) {
            updateData.attachments = req.body.attachments;
        }

        const { data: updated, error } = await supabase
            .from('qa_answers')
            .update(updateData)
            .eq('id', answerId)
            .select()
            .single();

        if (error) {
            return res.status(500).json({ success: false, error: error.message });
        }

        res.json({ success: true, data: updated });
    } catch (err) {
        console.error('PUT /api/qa/answers/:id error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/answers/{id}:
 *   delete:
 *     summary: Delete an answer (soft delete, author only)
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Answer deleted
 *       403:
 *         description: Only author can delete
 */
router.delete('/answers/:id', async (req, res) => {
    try {
        const userId = req.userId;
        const answerId = req.params.id;

        // Check ownership
        const { data: existing, error: fetchError } = await supabase
            .from('qa_answers')
            .select('guide_id, question_id')
            .eq('id', answerId)
            .single();

        if (fetchError || !existing) {
            return res.status(404).json({ success: false, error: 'Answer not found' });
        }

        if (existing.guide_id !== userId) {
            return res.status(403).json({ success: false, error: 'Only the answer author can delete' });
        }

        // Soft delete
        const { error } = await supabase
            .from('qa_answers')
            .update({ deleted_at: new Date().toISOString() })
            .eq('id', answerId);

        if (error) {
            return res.status(500).json({ success: false, error: error.message });
        }

        // Check if there are remaining active answers, update question status if needed
        const { count: remainingCount } = await supabase
            .from('qa_answers')
            .select('*', { count: 'exact', head: true })
            .eq('question_id', existing.question_id)
            .is('deleted_at', null);

        if (remainingCount === 0) {
            await supabase
                .from('qa_questions')
                .update({ status: 'pending', updated_at: new Date().toISOString() })
                .eq('id', existing.question_id);
        }

        res.json({ success: true, message: 'Answer deleted successfully' });
    } catch (err) {
        console.error('DELETE /api/qa/answers/:id error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

// ============================================
// GUIDE STATS & MY ANSWERS ENDPOINTS
// ============================================

/**
 * @swagger
 * /api/qa/stats:
 *   get:
 *     summary: Get Q&A statistics for the current user
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User's Q&A statistics
 */
router.get('/stats', async (req, res) => {
    try {
        const userId = req.userId;
        const userRole = req.userRole;

        if (userRole === 'guide') {
            // Count answers by this guide
            const { count: answeredCount, error } = await supabase
                .from('qa_answers')
                .select('*', { count: 'exact', head: true })
                .eq('guide_id', userId)
                .is('deleted_at', null);

            if (error) {
                return res.status(500).json({ success: false, error: error.message });
            }

            res.json({
                success: true,
                data: {
                    questions_answered: answeredCount || 0,
                },
            });
        } else {
            // Scholar stats - count their questions
            const { count: questionsCount, error } = await supabase
                .from('qa_questions')
                .select('*', { count: 'exact', head: true })
                .eq('asker_id', userId);

            if (error) {
                return res.status(500).json({ success: false, error: error.message });
            }

            res.json({
                success: true,
                data: {
                    questions_asked: questionsCount || 0,
                },
            });
        }
    } catch (err) {
        console.error('GET /api/qa/stats error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

/**
 * @swagger
 * /api/qa/my-answers:
 *   get:
 *     summary: Get questions answered by the current guide
 *     tags: [Q&A]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: List of questions the guide has answered
 */
router.get('/my-answers', requireRole(['guide']), async (req, res) => {
    try {
        const userId = req.userId;
        const { page = 1, limit = 20 } = req.query;
        const offset = (parseInt(page) - 1) * parseInt(limit);

        // Get answers by this guide
        const { data: answers, error, count } = await supabase
            .from('qa_answers')
            .select('*, question_id', { count: 'exact' })
            .eq('guide_id', userId)
            .is('deleted_at', null)
            .order('created_at', { ascending: false })
            .range(offset, offset + parseInt(limit) - 1);

        if (error) {
            return res.status(500).json({ success: false, error: error.message });
        }

        // Get the full questions for these answers
        const questionIds = [...new Set(answers.map(a => a.question_id))];
        const { data: questions } = await supabase
            .from('qa_questions')
            .select('*')
            .in('id', questionIds);

        // Get asker info
        const askerIds = [...new Set(questions?.map(q => q.asker_id) || [])];
        const { data: askers } = await supabase
            .from('users')
            .select('id, name, email, phone_number')
            .in('id', askerIds);

        const askerMap = {};
        if (askers) {
            askers.forEach(a => {
                askerMap[a.id] = a;
            });
        }

        // Combine answer with question info
        const enrichedAnswers = answers.map(answer => {
            const question = questions?.find(q => q.id === answer.question_id);
            return {
                ...answer,
                question: question ? {
                    ...enrichQuestion(question),
                    asker: askerMap[question.asker_id] || null,
                } : null,
            };
        });

        res.json({
            success: true,
            data: enrichedAnswers,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: count,
                totalPages: Math.ceil(count / parseInt(limit)),
            },
        });
    } catch (err) {
        console.error('GET /api/qa/my-answers error:', err);
        res.status(500).json({ success: false, error: 'Server error' });
    }
});

module.exports = router;
