/**
 * URL normalization utilities for consistent URL handling across the application
 */

/**
 * Normalizes URLs for storage in database
 * - Preserves Supabase storage URLs without modification
 * - Adds www. prefix to other domain URLs for consistency
 * @param {string} url - The URL to normalize
 * @returns {string|null} - Normalized URL or null if invalid
 */
const normalizeUrl = (url) => {
  if (!url || url.trim() === '') {return null;}
  const trimmedUrl = url.trim();
  
  // Handle Supabase storage URLs - they should not have www. prefix
  if (trimmedUrl.includes('supabase.co/storage')) {
    // If it has protocol, return as-is
    if (trimmedUrl.startsWith('https://') || trimmedUrl.startsWith('http://')) {
      return trimmedUrl;
    }
    // If it starts with www., remove it for Supabase URLs
    if (trimmedUrl.startsWith('www.')) {
      return trimmedUrl.replace('www.', '');
    }
    // Return Supabase URL as-is (without www.)
    return trimmedUrl;
  }
  
  // For non-Supabase URLs, apply the original logic
  // If it already has protocol, extract just the domain part
  if (trimmedUrl.startsWith('https://')) {
    const withoutProtocol = trimmedUrl.replace('https://', '');
    if (withoutProtocol.startsWith('www.')) {
      return withoutProtocol;
    }
    return `www.${withoutProtocol}`;
  }
  if (trimmedUrl.startsWith('http://')) {
    const withoutProtocol = trimmedUrl.replace('http://', '');
    if (withoutProtocol.startsWith('www.')) {
      return withoutProtocol;
    }
    return `www.${withoutProtocol}`;
  }
  
  // If it starts with www., keep as is
  if (trimmedUrl.startsWith('www.')) {
    return trimmedUrl;
  }
  
  // If it's just a domain, add www.
  if (trimmedUrl.includes('.')) {
    return `www.${trimmedUrl}`;
  }
  
  return trimmedUrl;
};

module.exports = {
  normalizeUrl,
};