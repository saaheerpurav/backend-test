const { supabase } = require('../config/supabase');

class BookmarkService {
  /**
   * List bookmarks for a user, optionally filtered by target_type
   */
  async listBookmarks(userId, targetType = null) {
    let q = supabase.from('scholar_bookmarks').select('*').eq('user_id', userId);
    if (targetType) { q = q.eq('target_type', targetType); }
    const { data, error } = await q.order('created_at', { ascending: false });
    if (error) { throw error; }
    return data || [];
  }

  /**
   * Add a bookmark. Uses upsert to avoid duplicate (user_id,target_type,target_id).
   */
  async addBookmark(userId, targetType, targetId, metadata = {}) {
    const record = {
      user_id: userId,
      target_type: targetType,
      target_id: String(targetId),
      metadata: metadata || {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Try upsert to respect unique constraint (user_id, target_type, target_id)
    const { data, error } = await supabase
      .from('scholar_bookmarks')
      .upsert(record, { onConflict: 'user_id,target_type,target_id' })
      .select()
      .single();

    if (error) { throw error; }
    return data;
  }

  /**
   * Remove a bookmark by its id (ensures user owns it)
   */
  async removeBookmarkById(userId, id) {
    const { data, error } = await supabase
      .from('scholar_bookmarks')
      .delete()
      .eq('id', id)
      .eq('user_id', userId);

    if (error) { throw error; }
    return data;
  }

  /**
   * Remove a bookmark by target (user_id + target_type + target_id)
   */
  async removeBookmark(userId, targetType, targetId) {
    const { data, error } = await supabase
      .from('scholar_bookmarks')
      .delete()
      .eq('user_id', userId)
      .eq('target_type', targetType)
      .eq('target_id', String(targetId));

    if (error) { throw error; }
    return data;
  }

  /**
   * Get single bookmark by id (ensures owner)
   */
  async getBookmarkById(userId, id) {
    const { data, error } = await supabase
      .from('scholar_bookmarks')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .single();

    if (error) { throw error; }
    return data;
  }
}

module.exports = new BookmarkService();
