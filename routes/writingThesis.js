/**
 * Writing & Thesis: thesis milestones, writing goals/logs, submission calendar
 * All routes require authenticateToken (req.userId).
 */

const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');

// ---------- Thesis milestones ----------
router.get('/milestones', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { data, error } = await supabase
      .from('thesis_milestones')
      .select('*')
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /writing-thesis/milestones', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/milestones', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { title, status, due_date, sort_order } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: 'title is required' });
    }

    const row = {
      user_id: userId,
      title: String(title).trim(),
      status: ['not_started', 'in_progress', 'done'].includes(status) ? status : 'not_started',
      due_date: due_date || null,
      sort_order: typeof sort_order === 'number' ? sort_order : 0,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('thesis_milestones').insert(row).select().single();
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /writing-thesis/milestones', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/milestones/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { id } = req.params;
    const { title, status, due_date, sort_order } = req.body || {};
    const updates = { updated_at: new Date().toISOString() };
    if (title !== undefined) updates.title = String(title).trim();
    if (status !== undefined && ['not_started', 'in_progress', 'done'].includes(status)) updates.status = status;
    if (due_date !== undefined) updates.due_date = due_date || null;
    if (sort_order !== undefined) updates.sort_order = parseInt(sort_order, 10) || 0;

    const { data, error } = await supabase
      .from('thesis_milestones')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Not found' });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('PATCH /writing-thesis/milestones', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/milestones/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
    const { id } = req.params;
    const { error } = await supabase.from('thesis_milestones').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /writing-thesis/milestones', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Writing goals (one per user) ----------
router.get('/goals', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { data, error } = await supabase
      .from('writing_goals')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    return res.json({ success: true, data: data || null });
  } catch (err) {
    console.error('GET /writing-thesis/goals', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.put('/goals', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { goal_type, target_value, unit } = req.body || {};
    const row = {
      user_id: userId,
      goal_type: goal_type === 'weekly' ? 'weekly' : 'daily',
      target_value: Math.max(0, parseInt(target_value, 10) || 500),
      unit: unit === 'hours' ? 'hours' : 'words',
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('writing_goals')
      .upsert(row, { onConflict: 'user_id' })
      .select()
      .single();

    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('PUT /writing-thesis/goals', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Writing logs ----------
router.get('/logs', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { from, to } = req.query;
    let q = supabase.from('writing_logs').select('*').eq('user_id', userId).order('log_date', { ascending: false });
    if (from) q = q.gte('log_date', from);
    if (to) q = q.lte('log_date', to);

    const { data, error } = await q.limit(90);
    if (error) throw error;

    const streak = computeStreak(data || []);
    return res.json({ success: true, data: data || [], streak });
  } catch (err) {
    console.error('GET /writing-thesis/logs', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

function computeStreak(logs) {
  if (!logs.length) return { current: 0, longest: 0 };
  const sorted = [...logs].sort((a, b) => new Date(b.log_date).getTime() - new Date(a.log_date).getTime());
  const dates = [...new Set(sorted.map((l) => l.log_date))].sort((a, b) => new Date(b).getTime() - new Date(a).getTime());
  let current = 0;
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < dates.length; i++) {
    const expected = new Date(today);
    expected.setDate(expected.getDate() - i);
    const expStr = expected.toISOString().slice(0, 10);
    if (dates[i] === expStr) current++;
    else break;
  }
  let longest = 1;
  let run = 1;
  for (let i = 1; i < dates.length; i++) {
    const prev = new Date(dates[i - 1]).getTime();
    const curr = new Date(dates[i]).getTime();
    if (prev - curr === 86400000) run++;
    else { longest = Math.max(longest, run); run = 1; }
  }
  longest = Math.max(longest, run);
  return { current, longest };
}

router.post('/logs', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { log_date, value, unit, note } = req.body || {};
    const dateStr = log_date || new Date().toISOString().slice(0, 10);
    const row = {
      user_id: userId,
      log_date: dateStr,
      value: Math.max(0, parseInt(value, 10) || 0),
      unit: unit === 'hours' ? 'hours' : 'words',
      note: note || null,
    };

    const { data, error } = await supabase
      .from('writing_logs')
      .upsert(row, { onConflict: 'user_id,log_date' })
      .select()
      .single();

    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /writing-thesis/logs', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------- Submission calendar ----------
router.get('/submissions', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { data, error } = await supabase
      .from('submission_calendar')
      .select('*')
      .eq('user_id', userId)
      .order('deadline', { ascending: true });

    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('GET /writing-thesis/submissions', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/submissions', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { title, deadline, event_type, url, reminder_days } = req.body || {};
    if (!title || !String(title).trim() || !deadline) {
      return res.status(400).json({ success: false, error: 'title and deadline are required' });
    }

    const row = {
      user_id: userId,
      title: String(title).trim(),
      deadline,
      event_type: ['conference', 'journal', 'grant', 'other'].includes(event_type) ? event_type : 'other',
      url: url || null,
      reminder_days: Math.max(0, parseInt(reminder_days, 10) || 7),
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase.from('submission_calendar').insert(row).select().single();
    if (error) throw error;
    return res.json({ success: true, data });
  } catch (err) {
    console.error('POST /writing-thesis/submissions', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.patch('/submissions/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { id } = req.params;
    const { title, deadline, event_type, url, reminder_days } = req.body || {};
    const updates = { updated_at: new Date().toISOString() };
    if (title !== undefined) updates.title = String(title).trim();
    if (deadline !== undefined) updates.deadline = deadline;
    if (event_type !== undefined && ['conference', 'journal', 'grant', 'other'].includes(event_type)) updates.event_type = event_type;
    if (url !== undefined) updates.url = url;
    if (reminder_days !== undefined) updates.reminder_days = Math.max(0, parseInt(reminder_days, 10) || 7);

    const { data, error } = await supabase
      .from('submission_calendar')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Not found' });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('PATCH /writing-thesis/submissions', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/submissions/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });
    const { id } = req.params;
    const { error } = await supabase.from('submission_calendar').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /writing-thesis/submissions', err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
