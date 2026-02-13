/**
 * Reading list – save papers from Paper Finder with due date, priority, notes.
 * GET /api/reading-list – list current user's saved papers
 * POST /api/reading-list – add a paper
 * PATCH /api/reading-list/:id – update due_date, priority, notes
 * DELETE /api/reading-list/:id – remove from list
 */

const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');

router.get('/', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { data, error } = await supabase
      .from('reading_list')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return res.json({ success: true, data: data || [] });
  } catch (err) {
    console.error('Reading list GET error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to fetch reading list' });
  }
});

router.post('/', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const {
      paper_id,
      title,
      authors,
      url,
      pdf_url,
      abstract,
      due_date,
      priority,
      notes,
    } = req.body || {};

    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: 'title is required' });
    }

    const row = {
      user_id: userId,
      paper_id: paper_id || null,
      title: String(title).trim(),
      authors: authors !== null && authors !== undefined ? String(authors) : null,
      url: url || null,
      pdf_url: pdf_url || null,
      abstract: abstract || null,
      due_date: due_date || null,
      priority: ['high', 'medium', 'low'].includes(priority) ? priority : 'medium',
      notes: notes || null,
      updated_at: new Date().toISOString(),
    };

    if (row.paper_id) {
      const existing = await supabase.from('reading_list').select('id').eq('user_id', userId).eq('paper_id', row.paper_id).maybeSingle();
      if (existing.data) {
        const updated = await supabase.from('reading_list').update(row).eq('id', existing.data.id).select().single();
        return res.json({ success: true, data: updated.data });
      }
    }

    const { data, error } = await supabase.from('reading_list').insert(row).select().single();

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ success: false, error: 'Paper already in your reading list' });
      }
      throw error;
    }
    return res.json({ success: true, data });
  } catch (err) {
    console.error('Reading list POST error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to add to reading list' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { id } = req.params;
    const { due_date, priority, notes } = req.body || {};

    const updates = { updated_at: new Date().toISOString() };
    if (due_date !== undefined) updates.due_date = due_date || null;
    if (priority !== undefined && ['high', 'medium', 'low'].includes(priority)) updates.priority = priority;
    if (notes !== undefined) updates.notes = notes;

    const { data, error } = await supabase
      .from('reading_list')
      .update(updates)
      .eq('id', id)
      .eq('user_id', userId)
      .select()
      .maybeSingle();

    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, error: 'Not found' });
    return res.json({ success: true, data });
  } catch (err) {
    console.error('Reading list PATCH error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to update' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ success: false, error: 'Not authenticated' });

    const { id } = req.params;
    const { error } = await supabase.from('reading_list').delete().eq('id', id).eq('user_id', userId);

    if (error) throw error;
    return res.json({ success: true });
  } catch (err) {
    console.error('Reading list DELETE error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to remove' });
  }
});

module.exports = router;
