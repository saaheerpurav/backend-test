const { supabase } = require('../config/supabase');
const path = require('path');
const { normalizeUrl } = require('../utils/urlUtils');
const { tokenizeAndNormalize, jaccardTokens, normalizePhrase } = require('../utils/matchHelpers');

class UserService {
    /**
     * Get user profile with optional institution details
     */
    async getProfile(userId) {
        const { data: profile, error } = await supabase
            .from('users')
            .select('*')
            .eq('id', userId)
            .single();

        if (error) { throw error; }

        let institutionData = null;
        if (profile && profile.institution_id) {
            const { data: institution, error: instError } = await supabase
                .from('institutions')
                .select('id, name, type, location, ranking')
                .eq('id', profile.institution_id)
                .single();

            if (!instError) {
                institutionData = institution;
            }
        }

        return {
            ...profile,
            institution: institutionData,
        };
    }

    /**
     * Update user profile
     */
    async updateProfile(userId, updateData) {
        const { data: updatedProfile, error } = await supabase
            .from('users')
            .update({
                ...updateData,
                updated_at: new Date().toISOString(),
            })
            .eq('id', userId)
            .select()
            .single();

        if (error) { throw error; }
        return updatedProfile;
    }

    /**
     * Handle user onboarding
     */
    async onboardUser(userId, user, role, onboardingData) {
        // Update users table
        const userTableData = {
            name: onboardingData.name,
            role: role,
            onboarded: true,
            phone_number: onboardingData.phone ? `+91${onboardingData.phone}` : null,
            primary_contact_type: onboardingData.phone ? 'phone' : 'email'
        };

        // If phone number wasn't provided in form but exists in auth user, preserve it
        if (!userTableData.phone_number && user && user.phone) {
            userTableData.phone_number = user.phone;
        }

        console.log(`👤 Onboarding user ${userId} as ${role}`);

        // Try to update existing user
        const { data: updatedUsers, error: updateError } = await supabase
            .from('users')
            .update(userTableData)
            .eq('id', userId)
            .select();

        if (updateError) {
            console.error('❌ Update user error:', updateError);
            throw updateError;
        }

        let currentUser = (updatedUsers && updatedUsers.length > 0) ? updatedUsers[0] : null;

        // If user record doesn't exist (update returned no rows), create/update it
        if (!currentUser) {
            console.log('👤 User not found via update, upserting record...');
            const upsertData = {
                id: userId,
                email: (user && user.email) ? user.email : null, // Convert empty string to null (email has UNIQUE constraint)
                ...userTableData,
            };

            // Use upsert to handle race conditions and re-submissions gracefully
            const { data: upsertedUsers, error: upsertError } = await supabase
                .from('users')
                .upsert(upsertData, { onConflict: 'id' })
                .select();

            if (upsertError) {
                console.error('❌ Upsert user error:', upsertError);
                throw upsertError;
            }

            if (upsertedUsers && upsertedUsers.length > 0) {
                currentUser = upsertedUsers[0];
                console.log('✅ User upserted successfully:', currentUser.id);
            } else {
                console.error('❌ Upsert succeeded but returned no data');
            }
        } else {
            console.log('✅ User updated successfully:', currentUser.id);
        }

        // Create role-specific profile
        try {
            if (role === 'guide') {
                await this._createGuideProfile(userId, onboardingData);
            } else if (role === 'scholar') {
                await this._createScholarProfile(userId, onboardingData);
            } else if (role === 'aspirant') {
                await this._createAspirantProfile(userId, onboardingData);
            }
        } catch (profileError) {
            console.error(`❌ Failed to create ${role} profile:`, profileError);
            throw profileError;
        }

        // Grant 3-day free trial (if user has no subscription yet)
        await this._ensureTrialSubscription(userId);

        // Return updated user profile
        // If we have currentUser, we can skip getProfile or use it as fallback
        try {
            return await this.getProfile(userId);
        } catch (fetchError) {
            console.error('⚠️ Failed to fetch complete profile after onboarding:', fetchError);
            if (currentUser) {
                console.log('⚠️ Returning local user data object as fallback');
                return {
                    ...currentUser,
                    institution: null
                };
            }
            throw fetchError;
        }
    }

    /**
     * Ensure new user has a 3-day free trial subscription. Idempotent: skips if they already have any subscription.
     */
    async _ensureTrialSubscription(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_subscriptions')
                .select('id')
                .eq('user_id', userId)
                .maybeSingle();

            if (existing) return;

            const now = new Date();
            const expiresAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);
            const row = {
                user_id: userId,
                plan_id: 'trial',
                status: 'active',
                started_at: now.toISOString(),
                expires_at: expiresAt.toISOString(),
            };
            const { error } = await supabase.from('user_subscriptions').insert(row);
            if (error) {
                // 23505 = unique constraint violation — subscription already exists (race condition)
                if (error.code === '23505') {
                    console.log('ℹ️ Trial subscription already exists for user:', userId);
                    return;
                }
                console.error('Failed to create trial subscription:', error);
                // Non-fatal: onboarding still succeeded
            }
        } catch (err) {
            console.error('Failed to ensure trial subscription:', err);
            // Non-fatal: onboarding still succeeded
        }
    }

    async _createGuideProfile(userId, data) {
        const nullifyEmpty = (val) => val === '' || val === undefined ? null : val;

        // Note: years_of_experience, papers_published, year_of_completion are TEXT columns in DB
        const profileData = {
            user_id: userId,
            years_of_experience: nullifyEmpty(data.years_of_experience) ? String(data.years_of_experience) : null,
            papers_published: nullifyEmpty(data.papers_published) ? String(data.papers_published) : null,
            full_name: nullifyEmpty(data.full_name) || nullifyEmpty(data.name),
            date_of_birth: nullifyEmpty(data.date_of_birth),
            gender: nullifyEmpty(data.gender),
            nationality: nullifyEmpty(data.nationality),
            state: nullifyEmpty(data.state),
            address: nullifyEmpty(data.address),
            undergraduate_degree: nullifyEmpty(data.undergraduate_degree),
            undergraduate_college: nullifyEmpty(data.undergraduate_college),
            masters_degree: nullifyEmpty(data.masters_degree),
            masters_college: nullifyEmpty(data.masters_college),
            year_of_completion: nullifyEmpty(data.year_of_completion) ? String(data.year_of_completion) : null,
            phd_institution: nullifyEmpty(data.phd_institution),
            field_of_study: nullifyEmpty(data.field_of_study),
            specialization: nullifyEmpty(data.specialization),
            primary_domain_id: data.primary_domain_id || null,
            primary_specialty_id: data.primary_specialty_id || null,
            primary_research_area_id: data.primary_research_area_id || null,
            areas_of_expertise_ids: data.areas_of_expertise_ids || null,
            current_institution: nullifyEmpty(data.current_institution),
            designation: nullifyEmpty(data.designation),
            areas_of_expertise: data.areas_of_expertise || [],
            phd_certificate_url: nullifyEmpty(data.phd_certificate_url),
        };

        const { error } = await supabase
            .from('guide_profiles')
            .upsert(profileData, { onConflict: 'user_id' });

        if (error) { throw error; }

        // Initialize wallet — wrapped in try-catch so it never blocks onboarding
        try {
            // First check if wallet already exists
            const { data: existingWallet } = await supabase
                .from('guide_wallets')
                .select('guide_id')
                .eq('guide_id', userId)
                .maybeSingle();

            if (!existingWallet) {
                await supabase
                    .from('guide_wallets')
                    .insert({ guide_id: userId, balance: 0 });
            }
        } catch (walletErr) {
            console.warn('⚠️ Wallet creation skipped (non-fatal):', walletErr?.message || walletErr);
        }
    }

    async _createScholarProfile(userId, data) {
        const nullifyEmpty = (val) => val === '' || val === undefined ? null : val;

        let dateOfBirth = nullifyEmpty(data.date_of_birth);
        if (dateOfBirth) {
            const date = new Date(dateOfBirth);
            if (!isNaN(date.getTime())) {
                dateOfBirth = date.toISOString().split('T')[0];
            } else {
                dateOfBirth = null;
            }
        }

        // Note: year_of_completion is TEXT column in DB
        const profileData = {
            user_id: userId,
            full_name: nullifyEmpty(data.full_name) || nullifyEmpty(data.name),
            date_of_birth: dateOfBirth,
            gender: nullifyEmpty(data.gender),
            nationality: nullifyEmpty(data.nationality),
            state: nullifyEmpty(data.state),
            address: nullifyEmpty(data.address),
            undergraduate_degree: nullifyEmpty(data.undergraduate_degree),
            undergraduate_college: nullifyEmpty(data.undergraduate_college),
            masters_degree: nullifyEmpty(data.masters_degree),
            masters_college: nullifyEmpty(data.masters_college),
            year_of_completion: nullifyEmpty(data.year_of_completion) ? String(data.year_of_completion) : null,
            phd_institution: nullifyEmpty(data.phd_institution),
            field_of_study: nullifyEmpty(data.field_of_study),
            specialization: nullifyEmpty(data.specialization),
            primary_domain_id: data.primary_domain_id || null,
            primary_specialty_id: data.primary_specialty_id || null,
            primary_research_area_id: data.primary_research_area_id || null,
            areas_of_interest_ids: data.areas_of_interest_ids || null,
        };

        if (data.phd_type) {
            profileData.phd_type = data.phd_type;
        }

        if (data.phd_type === "Part Time") {
            profileData.currently_employed = Boolean(data.currently_employed);
            if (data.currently_employed) {
                if (data.organization !== undefined) { profileData.organization = nullifyEmpty(data.organization); }
                if (data.position !== undefined) { profileData.position = nullifyEmpty(data.position); }
            }
        }

        if (data.phd_completed !== undefined) {
            profileData.phd_completed = Boolean(data.phd_completed);
            if (data.phd_completed) {
                if (data.phd_completion_year !== undefined) { profileData.phd_completion_year = parseInt(data.phd_completion_year); }
                if (data.current_position !== undefined) { profileData.current_position = nullifyEmpty(data.current_position); }
                if (data.current_institution_name !== undefined) { profileData.current_institution_name = nullifyEmpty(data.current_institution_name); }
            }
        }

        const { error } = await supabase
            .from('scholar_profiles')
            .upsert(profileData, { onConflict: 'user_id' });

        if (error) { throw error; }
    }

    async _createAspirantProfile(userId, data) {
        const nullifyEmpty = (val) => val === '' || val === undefined ? null : val;

        // Note: year_of_completion and years_of_experience are TEXT columns in DB
        const profileData = {
            user_id: userId,
            full_name: nullifyEmpty(data.full_name) || nullifyEmpty(data.name),
            date_of_birth: nullifyEmpty(data.date_of_birth),
            gender: nullifyEmpty(data.gender),
            nationality: nullifyEmpty(data.nationality),
            state: nullifyEmpty(data.state),
            address: nullifyEmpty(data.address),
            undergraduate_degree: nullifyEmpty(data.undergraduate_degree),
            undergraduate_college: nullifyEmpty(data.undergraduate_college),
            masters_degree: nullifyEmpty(data.masters_degree),
            masters_college: nullifyEmpty(data.masters_college),
            year_of_completion: nullifyEmpty(data.year_of_completion) ? String(data.year_of_completion) : null,
            career_path: nullifyEmpty(data.career_path),
            organization: nullifyEmpty(data.organization),
            position: nullifyEmpty(data.position),
            years_of_experience: nullifyEmpty(data.years_of_experience) ? String(data.years_of_experience) : null,
        };

        let result = await supabase
            .from('aspirant_profiles')
            .upsert(profileData, { onConflict: 'user_id' })
            .select();

        if (result.error) {
            // If DB has no UNIQUE on user_id, upsert fails. Fallback: insert or update.
            if (result.error.message && result.error.message.includes('ON CONFLICT')) {
                const { data: existing } = await supabase
                    .from('aspirant_profiles')
                    .select('id')
                    .eq('user_id', userId)
                    .maybeSingle();
                if (existing) {
                    const { error: updateErr } = await supabase
                        .from('aspirant_profiles')
                        .update(profileData)
                        .eq('user_id', userId);
                    if (updateErr) throw updateErr;
                } else {
                    const { error: insertErr } = await supabase
                        .from('aspirant_profiles')
                        .insert(profileData);
                    if (insertErr) throw insertErr;
                }
            } else {
                throw result.error;
            }
        }
    }

    /**
     * Get list of guides
     */
    async getGuides({ page = 1, limit = 10, expertise, institution }) {
        const offset = (page - 1) * limit;

        let query = supabase
            .from('users')
            .select(`
        id,
        name,
        email,
        institution_id,
        institutions (
          id,
          name,
          type,
          location
        ),
        guide_profiles (
          bio,
          years_of_experience,
          areas_of_expertise,
          designation
        )
      `)
            .eq('role', 'guide')
            .eq('onboarded', true)
            .range(offset, offset + limit - 1);

        if (expertise) {
            query = query.contains('guide_profiles.expertise_areas', [expertise]);
        }

        if (institution) {
            query = query.eq('institution_id', institution);
        }

        const { data: guides, error } = await query;

        if (error) { throw error; }

        return {
            guides,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total: guides.length,
            },
        };
    }

    /**
     * Get guide by ID
     */
    async getGuideById(id) {
        const { data: guide, error } = await supabase
            .from('users')
            .select(`
        *,
        institutions (
          id,
          name,
          type,
          location,
          ranking
        ),
        guide_profiles (
          *
        )
      `)
            .eq('id', id)
            .eq('role', 'guide')
            .single();

        if (error) { throw error; }
        return guide;
    }

    /**
     * Mentor–mentee matching algorithm (improved).
     * Scoring:
     *   - Same primary_domain_id: +100
     *   - Same primary_specialty_id: +50
     *   - Same primary_research_area_id: +30
     *   - Field/specialization: normalized tokens + Jaccard + substring, up to +40
     *   - Guide areas_of_expertise overlap with scholar: up to +30
     * Tie-break: score → domain → specialty → mentor load (fewer mentees first).
     */
    _matchScoreScholarGuide(scholar, gp) {
        const scholarDomainId = scholar.primary_domain_id || null;
        const scholarSpecialtyId = scholar.primary_specialty_id || null;
        const scholarAreaId = scholar.primary_research_area_id || null;
        const scholarField = (scholar.field_of_study || '').trim();
        const scholarSpec = (scholar.specialization || '').trim();
        const scholarStatement = (scholar.research_statement || '').trim();
        const gField = (gp.field_of_study || '').trim();
        const gSpec = (gp.specialization || '').trim();
        const gAreas = Array.isArray(gp.areas_of_expertise) ? gp.areas_of_expertise : [];

        const scholarTokens = tokenizeAndNormalize([scholarField, scholarSpec, scholarStatement].join(' '), 40);
        const scholarTokenSet = new Set(scholarTokens);
        const gFieldNorm = normalizePhrase(gField);
        const gSpecNorm = normalizePhrase(gSpec);
        const gFieldSpecTokens = tokenizeAndNormalize([gField, gSpec].join(' '), 30);

        let score = 0;
        if (scholarDomainId && gp.primary_domain_id === scholarDomainId) score += 100;
        if (scholarSpecialtyId && gp.primary_specialty_id === scholarSpecialtyId) score += 50;
        if (scholarAreaId && gp.primary_research_area_id === scholarAreaId) score += 30;

        let textScore = 0;
        if (scholarField && gField) {
            if (gFieldNorm === normalizePhrase(scholarField)) textScore += 22;
            else if (gFieldNorm.includes(normalizePhrase(scholarField)) || normalizePhrase(scholarField).includes(gFieldNorm)) textScore += 16;
            else {
                const j = jaccardTokens(scholarTokens, gFieldSpecTokens);
                const overlap = scholarTokens.filter((t) => gFieldNorm.includes(t) || gSpecNorm.includes(t)).length;
                textScore += Math.min(14, Math.round(j * 20) + Math.min(8, overlap * 2));
            }
        }
        if (scholarSpec && gSpec && textScore < 22) {
            if (gSpecNorm === normalizePhrase(scholarSpec)) textScore += 14;
            else if (gSpecNorm.includes(normalizePhrase(scholarSpec)) || normalizePhrase(scholarSpec).includes(gSpecNorm)) textScore += 10;
            else {
                const overlap = scholarTokens.filter((t) => gSpecNorm.includes(t)).length;
                textScore += Math.min(10, overlap * 2);
            }
        }
        score += Math.min(40, textScore);

        let expertiseScore = 0;
        const scholarPhrase = normalizePhrase([scholarField, scholarSpec].join(' '));
        for (const area of gAreas) {
            const a = (area || '').trim();
            if (!a) continue;
            const aNorm = normalizePhrase(a);
            if (scholarPhrase && aNorm.includes(scholarPhrase)) expertiseScore += 10;
            else if (scholarField && aNorm.includes(normalizePhrase(scholarField))) expertiseScore += 8;
            else if (scholarSpec && aNorm.includes(normalizePhrase(scholarSpec))) expertiseScore += 6;
            else if (scholarTokens.some((t) => t.length > 2 && aNorm.includes(t))) expertiseScore += 4;
        }
        score += Math.min(30, expertiseScore);

        return score;
    }

    /**
     * Get mentors matched to a scholar by domain/specialty similarity.
     * Returns guides sorted by: same domain > same specialty > text + expertise overlap.
     */
    async getMatchedMentors(scholarUserId) {
        const scholar = await this.getScholarProfile(scholarUserId);
        if (!scholar) {
            return { mentors: [], connectionIds: {} };
        }

        const { data: guideUserIds, error: usersError } = await supabase
            .from('users')
            .select('id')
            .eq('role', 'guide')
            .eq('onboarded', true);
        if (usersError || !guideUserIds?.length) {
            return { mentors: [], connectionIds: {} };
        }
        const ids = guideUserIds.map((u) => u.id);

        const { data: guideProfiles, error: profilesError } = await supabase
            .from('guide_profiles')
            .select('user_id, full_name, field_of_study, specialization, primary_domain_id, primary_specialty_id, primary_research_area_id, current_institution, designation, avatar_url, areas_of_expertise')
            .in('user_id', ids);
        if (profilesError || !guideProfiles?.length) {
            return { mentors: [], connectionIds: {} };
        }

        const { data: allConnections, error: connCountErr } = await supabase
            .from('mentor_mentee_connections')
            .select('mentor_id')
            .eq('status', 'accepted');
        const mentorMenteeCount = {};
        if (!connCountErr && allConnections) {
            allConnections.forEach((c) => {
                mentorMenteeCount[c.mentor_id] = (mentorMenteeCount[c.mentor_id] || 0) + 1;
            });
        }

        const { data: connections, error: connError } = await supabase
            .from('mentor_mentee_connections')
            .select('id, mentor_id, mentee_id, status')
            .eq('mentee_id', scholarUserId)
            .in('status', ['pending', 'accepted']);
        const connectionMap = {};
        let existingConnectionMentorId = null;
        if (!connError && connections && connections.length > 0) {
            connections.forEach((c) => {
                connectionMap[c.mentor_id] = { id: c.id, status: c.status };
            });
            existingConnectionMentorId = connections[0].mentor_id;
        }

        const score = (gp) => this._matchScoreScholarGuide(scholar, gp);

        const withScores = guideProfiles.map((gp) => ({
            ...gp,
            _score: score(gp),
            _menteeCount: mentorMenteeCount[gp.user_id] || 0,
        }));
        withScores.sort((a, b) => {
            if (b._score !== a._score) return b._score - a._score;
            const aDom = a.primary_domain_id === scholar.primary_domain_id ? 1 : 0;
            const bDom = b.primary_domain_id === scholar.primary_domain_id ? 1 : 0;
            if (bDom !== aDom) return bDom - aDom;
            const aSpec = a.primary_specialty_id === scholar.primary_specialty_id ? 1 : 0;
            const bSpec = b.primary_specialty_id === scholar.primary_specialty_id ? 1 : 0;
            if (bSpec !== aSpec) return bSpec - aSpec;
            return (a._menteeCount || 0) - (b._menteeCount || 0);
        });

        const allMentors = withScores.map(({ _score, _menteeCount, ...m }) => ({
            ...m,
            match_score: _score,
            connection: connectionMap[m.user_id] || null,
        }));

        // Return up to 3 mentors for the scholar to choose from (domain/sub-domain matched). If already connected, show that mentor first then 2 others.
        const TOP_N = 3;
        let mentors;
        if (existingConnectionMentorId) {
            const connected = allMentors.find((m) => m.user_id === existingConnectionMentorId);
            const others = allMentors.filter((m) => m.user_id !== existingConnectionMentorId).slice(0, TOP_N - 1);
            mentors = connected ? [connected, ...others] : allMentors.slice(0, TOP_N);
        } else {
            mentors = allMentors.slice(0, TOP_N);
        }

        const connectionIds = {};
        Object.keys(connectionMap).forEach((mid) => {
            connectionIds[mid] = connectionMap[mid].id;
        });

        return { mentors, connectionIds };
    }

    /**
     * Create a mentor-mentee connection (request). Mentee initiates.
     * One mentor per person: mentee can have only one accepted/pending connection at a time.
     */
    async createConnection(menteeId, mentorId) {
        const { data: existingWithOther, error: existingWithOtherError } = await supabase
            .from('mentor_mentee_connections')
            .select('id, mentor_id')
            .eq('mentee_id', menteeId)
            .neq('mentor_id', mentorId)
            .in('status', ['pending', 'accepted'])
            .limit(1);
        if (existingWithOtherError) throw existingWithOtherError;
        if (existingWithOther && existingWithOther.length > 0) {
            throw new Error('You can only be matched with one mentor. Disconnect from your current mentor first to connect with another.');
        }

        const { data: existingWithThisMentor, error: existingWithThisMentorError } = await supabase
            .from('mentor_mentee_connections')
            .select('id, mentor_id, mentee_id, status, created_at, updated_at')
            .eq('mentee_id', menteeId)
            .eq('mentor_id', mentorId)
            .order('created_at', { ascending: false })
            .limit(1);
        if (existingWithThisMentorError) throw existingWithThisMentorError;

        const latestConnectionWithMentor = existingWithThisMentor && existingWithThisMentor[0];
        if (latestConnectionWithMentor) {
            if (['pending', 'accepted'].includes(latestConnectionWithMentor.status)) {
                return { connection: latestConnectionWithMentor, created: false };
            }

            const { data: reactivatedConnection, error: reactivateError } = await supabase
                .from('mentor_mentee_connections')
                .update({
                    status: 'accepted',
                    updated_at: new Date().toISOString(),
                })
                .eq('id', latestConnectionWithMentor.id)
                .select()
                .single();
            if (reactivateError) throw reactivateError;

            return { connection: reactivatedConnection, created: false, reactivated: true };
        }

        const { data: connection, error } = await supabase
            .from('mentor_mentee_connections')
            .insert({
                mentor_id: mentorId,
                mentee_id: menteeId,
                status: 'accepted', // auto-accept so scholar can start video chat right away
            })
            .select()
            .single();
        if (error) throw error;
        return { connection, created: true };
    }

    /**
     * Get connections for current user (as mentee or mentor).
     */
    async getMyConnections(userId, role) {
        const col = role === 'guide' ? 'mentor_id' : 'mentee_id';
        const { data: list, error } = await supabase
            .from('mentor_mentee_connections')
            .select('id, mentor_id, mentee_id, status, created_at, updated_at')
            .eq(col, userId)
            .in('status', ['pending', 'accepted']);
        if (error) throw error;
        return list || [];
    }

    /**
     * Update connection status (accept/reject by mentor, or cancel by mentee).
     */
    async updateConnectionStatus(connectionId, status, userId) {
        const { data: conn, error: fetchErr } = await supabase
            .from('mentor_mentee_connections')
            .select('mentor_id, mentee_id')
            .eq('id', connectionId)
            .single();
        if (fetchErr || !conn) throw new Error('Connection not found');
        const isMentor = conn.mentor_id === userId;
        const isMentee = conn.mentee_id === userId;
        if (!isMentor && !isMentee) throw new Error('Not authorized to update this connection');
        const allowed = isMentor ? ['accepted', 'rejected'] : ['rejected'];
        if (!allowed.includes(status)) throw new Error('Invalid status for this user');
        const { data: updated, error } = await supabase
            .from('mentor_mentee_connections')
            .update({ status, updated_at: new Date().toISOString() })
            .eq('id', connectionId)
            .select()
            .single();
        if (error) throw error;
        return updated;
    }

    /**
     * Delete user account
     */
    async deleteAccount(userId) {
        const { error } = await supabase.auth.admin.deleteUser(userId);
        if (error) { throw error; }
    }

    /**
     * Get scholar profile
     */
    async getScholarProfile(userId) {
        const { data, error } = await supabase
            .from('scholar_profiles')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .single();

        if (error) { throw error; }
        return data;
    }

    /**
     * Get guide profile
     */
    async getGuideProfile(userId) {
        const { data, error } = await supabase
            .from('guide_profiles')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .single();

        if (error) { throw error; }
        return data;
    }

    /**
     * Get aspirant profile
     */
    async getAspirantProfile(userId) {
        const { data, error } = await supabase
            .from('aspirant_profiles')
            .select('*')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .single();

        if (error) { throw error; }
        return data;
    }

    /**
     * Update aspirant profile
     */
    async updateAspirantProfile(userId, data) {
        const cleanedBody = this._cleanProfileData(data);

        const profileData = {
            ...cleanedBody,
            updated_at: new Date().toISOString(),
        };

        const { data: updatedProfile, error } = await supabase
            .from('aspirant_profiles')
            .upsert({ user_id: userId, ...profileData }, { onConflict: 'user_id' })
            .select()
            .single();

        if (error) { throw error; }
        return updatedProfile;
    }

    /**
     * Update scholar profile
     */
    async updateScholarProfile(userId, data) {
        const cleanedBody = this._cleanProfileData(data);

        const profileData = {
            ...cleanedBody,
            updated_at: new Date().toISOString(),
        };

        const { data: updatedProfile, error } = await supabase
            .from('scholar_profiles')
            .upsert({ user_id: userId, ...profileData }, { onConflict: 'user_id' })
            .select()
            .single();

        if (error) { throw error; }
        return updatedProfile;
    }

    /**
     * Update guide profile
     */
    async updateGuideProfile(userId, data) {
        const cleanedBody = this._cleanProfileData(data);

        const profileData = {
            ...cleanedBody,
            updated_at: new Date().toISOString(),
        };

        const { data: updatedProfile, error } = await supabase
            .from('guide_profiles')
            .upsert({ user_id: userId, ...profileData }, { onConflict: 'user_id' })
            .select()
            .single();

        if (error) { throw error; }
        return updatedProfile;
    }

    _cleanProfileData(data) {
        const cleaned = { ...data };
        Object.keys(cleaned).forEach(key => {
            if (cleaned[key] === '' && key !== 'full_name') {
                cleaned[key] = null;
            }
        });

        if (cleaned.full_name && cleaned.full_name.trim() === '') {
            delete cleaned.full_name;
        }

        if (cleaned.linkedin) { cleaned.linkedin = normalizeUrl(cleaned.linkedin); }
        if (cleaned.avatar_url) { cleaned.avatar_url = normalizeUrl(cleaned.avatar_url); }
        if (cleaned.phd_certificate_url) { cleaned.phd_certificate_url = normalizeUrl(cleaned.phd_certificate_url); }

        return cleaned;
    }

    /**
     * Upload avatar
     */
    async uploadAvatar(userId, file, role) {
        const fileExtension = path.extname(file.originalname);
        const fileName = `${userId}_${Date.now()}${fileExtension}`;

        const { error: uploadError } = await supabase.storage
            .from('avatars')
            .upload(fileName, file.buffer, {
                contentType: file.mimetype,
                cacheControl: '3600',
                upsert: false,
            });

        if (uploadError) { throw uploadError; }

        const { data: { publicUrl } } = supabase.storage
            .from('avatars')
            .getPublicUrl(fileName);

        const tableMap = {
            'aspirant': 'aspirant_profiles',
            'scholar': 'scholar_profiles',
            'guide': 'guide_profiles',
        };

        const tableName = tableMap[role];
        if (!tableName) {
            await supabase.storage.from('avatars').remove([fileName]);
            throw new Error('Invalid user role');
        }

        const { error: updateError } = await supabase
            .from(tableName)
            .update({ avatar_url: publicUrl })
            .eq('user_id', userId);

        if (updateError) {
            await supabase.storage.from('avatars').remove([fileName]);
            throw updateError;
        }

        return { avatar_url: publicUrl, fileName };
    }

    /**
     * Delete avatar
     */
    async deleteAvatar(fileName) {
        const { error } = await supabase.storage
            .from('avatars')
            .remove([fileName]);

        if (error) { throw error; }
    }
}

module.exports = new UserService();
