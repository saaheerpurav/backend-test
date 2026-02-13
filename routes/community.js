/**
 * Collaboration & Community: study groups, discussions, collaborator matching, mentor reviews.
 * All routes require authenticateToken (req.userId).
 */

const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');
const { authenticateToken } = require('../middleware/auth');

router.use(authenticateToken);

// ---------- Study groups ----------
router.get('/study-groups', async (req, res) => {
  try {
    const userId = req.userId;
    const { data: myMembers } = await supabase.from('study_group_members').select('group_id').eq('user_id', userId);
    const myGroupIds = (myMembers || []).map((m) => m.group_id);
    let myGroups = [];
    if (myGroupIds.length > 0) {
      const { data, error } = await supabase.from('study_groups').select('*').in('id', myGroupIds).order('updated_at', { ascending: false });
      if (error) throw error;
      myGroups = data || [];
    }
    const { data: allPublic } = await supabase.from('study_groups').select('*').eq('is_public', true).order('updated_at', { ascending: false }).limit(50);
    const discover = (allPublic || []).filter((g) => !myGroupIds.includes(g.id)).slice(0, 20);
    return res.json({ success: true, data: { myGroups, discover } });
  } catch (err) {
    console.error('GET /community/study-groups', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/study-groups', async (req, res) => {
  try {
    const userId = req.userId;
    const { name, description, goal_description, goal_value, goal_unit, max_members, is_public } = req.body || {};
    if (!name || !String(name).trim()) return res.status(400).json({ success: false, error: 'name is required' });
    const row = {
      created_by: userId,
      name: String(name).trim(),
      description: description ? String(description).trim() : null,
      goal_description: goal_description ? String(goal_description).trim() : null,
      goal_value: typeof goal_value === 'number' ? goal_value : 500,
      goal_unit: ['words', 'hours', 'pages'].includes(goal_unit) ? goal_unit : 'words',
      max_members: typeof max_members === 'number' ? Math.min(50, max_members) : 10,
      is_public: is_public !== false,
      updated_at: new Date().toISOString(),
    };
    const { data: group, error: insertError } = await supabase.from('study_groups').insert(row).select().single();
    if (insertError) throw insertError;
    await supabase.from('study_group_members').insert({ group_id: group.id, user_id: userId, role: 'owner' });
    return res.json({ success: true, data: group });
  } catch (err) {
    console.error('POST /community/study-groups', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/study-groups/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { data: group, error } = await supabase.from('study_groups').select('*').eq('id', id).single();
    if (error || !group) return res.status(404).json({ success: false, error: 'Group not found' });
    const { data: members } = await supabase.from('study_group_members').select('user_id, role, joined_at').eq('group_id', id);
    const { data: recentCheckIns } = await supabase
      .from('study_group_check_ins')
      .select('*')
      .eq('group_id', id)
      .gte('check_in_date', new Date().toISOString().slice(0, 10))
      .order('check_in_date', { ascending: false })
      .limit(30);
    return res.json({ success: true, data: { ...group, members: members || [], recentCheckIns: recentCheckIns || [] } });
  } catch (err) {
    console.error('GET /community/study-groups/:id', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/study-groups/:id/join', async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { data: group } = await supabase.from('study_groups').select('id, max_members').eq('id', id).single();
    if (!group) return res.status(404).json({ success: false, error: 'Group not found' });
    const { count } = await supabase.from('study_group_members').select('*', { count: 'exact', head: true }).eq('group_id', id);
    if (count >= group.max_members) return res.status(400).json({ success: false, error: 'Group is full' });
    const { error: joinError } = await supabase.from('study_group_members').insert({ group_id: id, user_id: userId, role: 'member' });
    if (joinError) {
      if (joinError.code === '23505') return res.status(400).json({ success: false, error: 'Already a member' });
      throw joinError;
    }
    return res.json({ success: true, message: 'Joined group' });
  } catch (err) {
    console.error('POST /community/study-groups/:id/join', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/study-groups/:id/leave', async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { error } = await supabase.from('study_group_members').delete().eq('group_id', id).eq('user_id', userId);
    if (error) throw error;
    return res.json({ success: true, message: 'Left group' });
  } catch (err) {
    console.error('POST /community/study-groups/:id/leave', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/study-groups/:id/check-in', async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { check_in_date, value, note } = req.body || {};
    const date = check_in_date || new Date().toISOString().slice(0, 10);
    const { data: member } = await supabase.from('study_group_members').select('id').eq('group_id', id).eq('user_id', userId).single();
    if (!member) return res.status(403).json({ success: false, error: 'Not a member' });
    const row = { group_id: id, user_id: userId, check_in_date: date, value: typeof value === 'number' ? value : 0, note: note ? String(note).trim() : null };
    const { data, error } = await supabase.from('study_group_check_ins').upsert(row, { onConflict: 'group_id,user_id,check_in_date' }).select().single();
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /community/study-groups/:id/check-in', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Discussion threads ----------
router.get('/discussions/topics', async (req, res) => {
  try {
    const { data, error } = await supabase.from('discussion_topics').select('*').order('sort_order', { ascending: true });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /community/discussions/topics', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/discussions/topics/:topicId/posts', async (req, res) => {
  try {
    const { topicId } = req.params;
    const { data: posts, error } = await supabase
      .from('discussion_posts')
      .select('*')
      .eq('topic_id', topicId)
      .is('parent_id', null)
      .order('created_at', { ascending: false });
    if (error) throw error;
    const withReplies = await Promise.all(
      (posts || []).map(async (p) => {
        const { data: replies } = await supabase.from('discussion_posts').select('*').eq('parent_id', p.id).order('created_at', { ascending: true });
        return { ...p, replies: replies || [] };
      })
    );
    return res.json({ success: true, data: withReplies });
  } catch (err) {
    console.error('GET /community/discussions/topics/:topicId/posts', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/discussions/topics/:topicId/posts', async (req, res) => {
  try {
    const userId = req.userId;
    const { topicId } = req.params;
    const { title, body, parent_id } = req.body || {};
    if (!body || !String(body).trim()) return res.status(400).json({ success: false, error: 'body is required' });
    const row = {
      topic_id: topicId,
      user_id: userId,
      parent_id: parent_id || null,
      title: title ? String(title).trim() : null,
      body: String(body).trim(),
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('discussion_posts').insert(row).select().single();
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /community/discussions/topics/:topicId/posts', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Collaborator matching ----------
router.get('/collaborator', async (req, res) => {
  try {
    const { domain, stage } = req.query || {};
    let q = supabase.from('collaborator_listings').select('*').order('created_at', { ascending: false });
    if (domain) q = q.eq('domain', domain);
    if (stage) q = q.eq('stage', stage);
    const { data, error } = await q.limit(100);
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /community/collaborator', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/collaborator/me', async (req, res) => {
  try {
    const userId = req.userId;
    const { data, error } = await supabase.from('collaborator_listings').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /community/collaborator/me', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/collaborator', async (req, res) => {
  try {
    const userId = req.userId;
    const { title, domain, stage, interests, description } = req.body || {};
    if (!title || !String(title).trim()) return res.status(400).json({ success: false, error: 'title is required' });
    const stageOk = ['phd_early', 'phd_mid', 'phd_late', 'postdoc', 'faculty', 'other'].includes(stage) ? stage : null;
    const row = {
      user_id: userId,
      title: String(title).trim(),
      domain: domain ? String(domain).trim() : null,
      stage: stageOk,
      interests: interests ? String(interests).trim() : null,
      description: description ? String(description).trim() : null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase.from('collaborator_listings').insert(row).select().single();
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /community/collaborator', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/collaborator/:id', async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { title, domain, stage, interests, description } = req.body || {};
    const updates = { updated_at: new Date().toISOString() };
    if (title !== undefined) updates.title = String(title).trim();
    if (domain !== undefined) updates.domain = domain ? String(domain).trim() : null;
    if (stage !== undefined) updates.stage = ['phd_early', 'phd_mid', 'phd_late', 'postdoc', 'faculty', 'other'].includes(stage) ? stage : null;
    if (interests !== undefined) updates.interests = interests ? String(interests).trim() : null;
    if (description !== undefined) updates.description = description ? String(description).trim() : null;
    const { data, error } = await supabase.from('collaborator_listings').update(updates).eq('id', id).eq('user_id', userId).select().single();
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Listing not found' });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('PATCH /community/collaborator/:id', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/collaborator/:id', async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { error } = await supabase.from('collaborator_listings').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    return res.json({ success: true, message: 'Deleted' });
  } catch (err) {
    console.error('DELETE /community/collaborator/:id', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Mentor reviews ----------
router.post('/mentor-reviews', async (req, res) => {
  try {
    const userId = req.userId;
    const { session_id, mentor_id, rating, is_anonymous, feedback } = req.body || {};
    const mentorId = mentor_id || null;
    const sessionId = session_id || null;
    if (!sessionId && !mentorId) return res.status(400).json({ success: false, error: 'session_id or mentor_id required' });
    if (!rating || rating < 1 || rating > 5) return res.status(400).json({ success: false, error: 'rating 1-5 required' });
    let resolvedMentorId = mentorId;
    if (sessionId) {
      const { data: session } = await supabase.from('sessions').select('mentor_id, mentee_id').eq('id', sessionId).single();
      if (!session) return res.status(404).json({ success: false, error: 'Session not found' });
      if (session.mentee_id !== userId) return res.status(403).json({ success: false, error: 'Only mentee can review this session' });
      resolvedMentorId = session.mentor_id;
    }
    const row = {
      session_id: sessionId || null,
      mentor_id: resolvedMentorId,
      reviewer_id: userId,
      rating: parseInt(rating, 10),
      is_anonymous: is_anonymous === true,
      feedback: feedback ? String(feedback).trim() : null,
    };
    const { data, error } = await supabase.from('mentor_reviews').insert(row).select().single();
    if (error) {
      if (error.code === '23505') return res.status(400).json({ success: false, error: 'This session was already reviewed' });
      throw error;
    }
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /community/mentor-reviews', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/mentor-reviews/me', async (req, res) => {
  try {
    const userId = req.userId;
    const { data, error } = await supabase.from('mentor_reviews').select('*').eq('reviewer_id', userId).order('created_at', { ascending: false });
    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /community/mentor-reviews/me', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.get('/mentor-reviews/sessions-to-review', async (req, res) => {
  try {
    const userId = req.userId;
    const { data: sessions } = await supabase
      .from('sessions')
      .select('id, mentor_id, scheduled_start, title')
      .eq('mentee_id', userId)
      .eq('status', 'completed')
      .order('scheduled_start', { ascending: false })
      .limit(20);
    const { data: existing } = await supabase.from('mentor_reviews').select('session_id').eq('reviewer_id', userId).in('session_id', (sessions || []).map((s) => s.id).filter(Boolean));
    const reviewedIds = new Set((existing || []).map((r) => r.session_id));
    const toReview = (sessions || []).filter((s) => !reviewedIds.has(s.id));
    return res.json({ success: true, data: toReview });
  } catch (err) {
    console.error('GET /community/mentor-reviews/sessions-to-review', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
