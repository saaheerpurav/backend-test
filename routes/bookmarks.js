const express = require('express');
const router = express.Router();
const bookmarkService = require('../services/bookmarkService');
const { authenticateToken } = require('../middleware/auth');

/**
 * List bookmarks for current user
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const targetType = req.query.target_type || null;
    const userId = req.userId;
    const data = await bookmarkService.listBookmarks(userId, targetType);
    res.json({ status: 'success', data, count: data.length });
  } catch (error) {
    console.error('Bookmarks list error:', error);
    res.status(500).json({ status: 'error', error: 'Failed to fetch bookmarks' });
  }
});

/**
 * Add a bookmark
 */
router.post('/', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { target_type, target_id, metadata } = req.body;
    if (!target_type || !target_id) {
      return res.status(400).json({ status: 'error', error: 'target_type and target_id are required' });
    }

    const created = await bookmarkService.addBookmark(userId, target_type, target_id, metadata);
    res.json({ status: 'success', data: created });
  } catch (error) {
    console.error('Add bookmark error:', error);
    res.status(500).json({ status: 'error', error: 'Failed to add bookmark' });
  }
});

/**
 * Delete a bookmark by id
 */
router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const removed = await bookmarkService.removeBookmarkById(userId, id);
    res.json({ status: 'success', data: removed });
  } catch (error) {
    console.error('Remove bookmark error:', error);
    res.status(500).json({ status: 'error', error: 'Failed to remove bookmark' });
  }
});

module.exports = router;
