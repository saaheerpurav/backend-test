/**
 * Learning tab: XP and completed flashcards for scholars.
 * GET /api/learning/me - current user's XP and completed card IDs
 * POST /api/learning/complete - mark a card complete and award XP
 * GET /api/learning/leaderboard - top users by learning_xp + current user rank
 */

const express = require('express');
const router = express.Router();
const { supabase } = require('../config/supabase');

const XP_PER_CARD = 10;

/**
 * Get scholar profile row by user_id (for learning columns).
 * Columns learning_xp and completed_learning_cards must exist (run migration first).
 */
async function getScholarLearning(userId) {
  const { data, error } = await supabase
    .from('scholar_profiles')
    .select('id, learning_xp, completed_learning_cards')
    .eq('user_id', userId)
    .single();

  if (error) {
    if (error.code === 'PGRST116') return null; // no row
    throw error;
  }
  return data;
}

/**
 * GET /api/learning/me
 * Returns { success, data: { xp, completedCardIds } }
 */
router.get('/me', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Not authenticated' });
    }

    const row = await getScholarLearning(userId);
    const xp = row ? (row.learning_xp ?? 0) : 0;
    const completed = row && Array.isArray(row.completed_learning_cards) ? row.completed_learning_cards : [];

    return res.json({
      success: true,
      data: { xp, completedCardIds: completed },
    });
  } catch (err) {
    console.error('GET /api/learning/me error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to fetch learning progress' });
  }
});

/**
 * POST /api/learning/complete
 * Body: { cardId: string }
 * Awards XP_PER_CARD and appends cardId to completed_learning_cards if not already completed.
 */
router.post('/complete', async (req, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Not authenticated' });
    }

    const { cardId } = req.body || {};
    if (!cardId || typeof cardId !== 'string') {
      return res.status(400).json({ success: false, error: 'cardId is required' });
    }

    const row = await getScholarLearning(userId);
    if (!row) {
      return res.status(404).json({ success: false, error: 'Scholar profile not found' });
    }

    const completed = Array.isArray(row.completed_learning_cards) ? row.completed_learning_cards : [];
    if (completed.includes(cardId)) {
      return res.json({
        success: true,
        data: { xp: row.learning_xp ?? 0, completedCardIds: completed, alreadyCompleted: true },
      });
    }

    const newCompleted = [...completed, cardId];
    const newXp = (row.learning_xp ?? 0) + XP_PER_CARD;

    const { error: updateError } = await supabase
      .from('scholar_profiles')
      .update({
        learning_xp: newXp,
        completed_learning_cards: newCompleted,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', userId);

    if (updateError) {
      console.error('POST /api/learning/complete update error:', updateError);
      return res.status(500).json({ success: false, error: updateError.message });
    }

    return res.json({
      success: true,
      data: { xp: newXp, completedCardIds: newCompleted, xpEarned: XP_PER_CARD },
    });
  } catch (err) {
    console.error('POST /api/learning/complete error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to complete card' });
  }
});

/**
 * GET /api/learning/leaderboard
 * Query: limit (default 10)
 * Returns { success, data: { entries: [{ rank, userId, fullName, xp }], myRank, myXp } }
 */
router.get('/leaderboard', async (req, res) => {
  try {
    const userId = req.userId;
    const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);

    // Fetch only the top `limit` scholars ordered by learning_xp (no full-table read).
    const { data: topScholars, error: topError } = await supabase
      .from('scholar_profiles')
      .select('user_id, full_name, learning_xp')
      .order('learning_xp', { ascending: false })
      .limit(limit);

    if (topError) {
      console.error('GET /api/learning/leaderboard fetch error:', topError);
      return res.status(500).json({ success: false, error: topError.message });
    }

    // Map the limited result set and assign ranks based on position.
    const entries = (topScholars || []).map((s, index) => ({
      rank: index + 1,
      userId: s.user_id,
      fullName: s.full_name || 'Scholar',
      xp: s.learning_xp ?? 0,
    }));

    let myRank = null;
    let myXp = 0;

    if (userId) {
      // Get current user's learning XP.
      const myLearningRow = await getScholarLearning(userId);
      if (myLearningRow && typeof myLearningRow.learning_xp === 'number') {
        myXp = myLearningRow.learning_xp;

        // Count how many scholars have strictly higher XP to compute rank.
        const {
          count: higherCount,
          error: rankError,
        } = await supabase
          .from('scholar_profiles')
          .select('id', { count: 'exact', head: true })
          .gt('learning_xp', myXp);

        if (rankError) {
          console.error('GET /api/learning/leaderboard rank fetch error:', rankError);
        } else if (typeof higherCount === 'number') {
          myRank = higherCount + 1;
        }
      }
    }

    // Total participants in the leaderboard (count only, no full data transfer).
    const {
      count: totalParticipants,
      error: totalCountError,
    } = await supabase
      .from('scholar_profiles')
      .select('id', { count: 'exact', head: true });

    if (totalCountError) {
      console.error('GET /api/learning/leaderboard total count error:', totalCountError);
      return res.status(500).json({ success: false, error: totalCountError.message });
    }

    return res.json({
      success: true,
      data: {
        entries,
        myRank,
        myXp,
        totalParticipants: typeof totalParticipants === 'number' ? totalParticipants : 0,
      },
    });
  } catch (err) {
    console.error('GET /api/learning/leaderboard error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to fetch leaderboard' });
  }
});

module.exports = router;
