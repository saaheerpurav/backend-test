const userService = require('../services/userService');
const { userSchemas } = require('../validation/schemas');

class UserController {
    async getProfile(req, res, next) {
        try {
            let profile = null;
            try {
                profile = await userService.getProfile(req.userId);
            } catch (error) {
                // If profile not found (PGRST116), return null profile but successful response
                // This allows the frontend to get the authenticated user ID even if they haven't onboarded yet
                if (error.code === 'PGRST116') {
                    profile = null;
                } else {
                    throw error;
                }
            }

            res.json({
                success: true,
                data: {
                    user: req.user,
                    profile
                },
            });
        } catch (error) {
            next(error);
        }
    }

    async updateProfile(req, res, next) {
        try {
            const { error: validationError, value } = userSchemas.updateProfile.validate(req.body);
            if (validationError) {
                return res.status(400).json({
                    success: false,
                    error: validationError.details[0].message,
                });
            }

            const updatedProfile = await userService.updateProfile(req.userId, value);
            res.json({
                success: true,
                message: 'Profile updated successfully',
                data: { profile: updatedProfile },
            });
        } catch (error) {
            next(error);
        }
    }

    async onboardUser(req, res, next) {
        try {
            console.log('🔍 Received onboarding request body:', JSON.stringify(req.body, null, 2));

            const { error: validationError, value } = userSchemas.onboarding.validate(req.body);
            if (validationError) {
                console.error('❌ Validation error:', validationError.details[0].message);
                return res.status(400).json({
                    success: false,
                    error: validationError.details[0].message,
                });
            }

            const updatedProfile = await userService.onboardUser(req.userId, req.user, value.role, value);

            res.json({
                success: true,
                message: 'Onboarding completed successfully',
                data: { profile: updatedProfile },
            });
        } catch (error) {
            console.error('❌ Onboarding error:', error);
            next(error);
        }
    }

    async getGuides(req, res, next) {
        try {
            const { page = 1, limit = 10, expertise, institution } = req.query;
            const result = await userService.getGuides({ page, limit, expertise, institution });

            res.json({
                success: true,
                data: result,
            });
        } catch (error) {
            next(error);
        }
    }

    async getGuideById(req, res, next) {
        try {
            const guide = await userService.getGuideById(req.params.id);
            res.json({
                success: true,
                data: { guide },
            });
        } catch (error) {
            if (error.code === 'PGRST116') {
                return res.status(404).json({
                    success: false,
                    error: 'Guide not found',
                });
            }
            next(error);
        }
    }

    async getMatchMentors(req, res, next) {
        try {
            const result = await userService.getMatchedMentors(req.userId);
            res.json({
                success: true,
                data: result,
            });
        } catch (error) {
            next(error);
        }
    }

    async createConnection(req, res, next) {
        try {
            const mentorId = req.body.mentor_id;
            if (!mentorId) {
                return res.status(400).json({ success: false, error: 'mentor_id is required' });
            }
            const result = await userService.createConnection(req.userId, mentorId);
            res.status(result.created ? 201 : 200).json({
                success: true,
                data: result.connection,
                created: result.created,
            });
        } catch (error) {
            next(error);
        }
    }

    async getMyConnections(req, res, next) {
        try {
            const profile = await userService.getProfile(req.userId);
            const role = profile?.role || 'scholar';
            const list = await userService.getMyConnections(req.userId, role);
            res.json({
                success: true,
                data: list,
            });
        } catch (error) {
            next(error);
        }
    }

    async updateConnectionStatus(req, res, next) {
        try {
            const { status } = req.body;
            if (!status || !['accepted', 'rejected'].includes(status)) {
                return res.status(400).json({ success: false, error: 'status must be accepted or rejected' });
            }
            const updated = await userService.updateConnectionStatus(req.params.id, status, req.userId);
            res.json({
                success: true,
                data: updated,
            });
        } catch (error) {
            if (error.message === 'Connection not found' || error.message === 'Not authorized to update this connection') {
                return res.status(403).json({ success: false, error: error.message });
            }
            next(error);
        }
    }

    async deleteAccount(req, res, next) {
        try {
            await userService.deleteAccount(req.userId);
            res.json({
                success: true,
                message: 'Account deleted successfully',
            });
        } catch (error) {
            next(error);
        }
    }

    async getScholarProfile(req, res, next) {
        try {
            const profile = await userService.getScholarProfile(req.userId);
            res.json({
                success: true,
                data: { profile },
            });
        } catch (error) {
            if (error.code === 'PGRST116') {
                return res.status(404).json({
                    success: false,
                    error: 'Scholar profile not found',
                });
            }
            next(error);
        }
    }

    async getGuideProfile(req, res, next) {
        try {
            const profile = await userService.getGuideProfile(req.userId);
            res.json({
                success: true,
                data: { profile },
            });
        } catch (error) {
            if (error.code === 'PGRST116') {
                return res.status(404).json({
                    success: false,
                    error: 'Guide profile not found',
                });
            }
            next(error);
        }
    }

    async getAspirantProfile(req, res, next) {
        try {
            const profile = await userService.getAspirantProfile(req.userId);
            res.json({
                success: true,
                data: { profile },
            });
        } catch (error) {
            if (error.code === 'PGRST116') {
                return res.status(404).json({
                    success: false,
                    error: 'Aspirant profile not found',
                });
            }
            next(error);
        }
    }

    async updateAspirantProfile(req, res, next) {
        try {
            const { error: validationError, value } = userSchemas.updateAspirantProfile.validate(req.body);
            if (validationError) {
                return res.status(400).json({
                    success: false,
                    error: `Validation failed: ${validationError.details[0].message}`,
                    details: validationError.details,
                });
            }

            const updatedProfile = await userService.updateAspirantProfile(req.userId, value);
            res.json({
                success: true,
                message: 'Aspirant profile updated successfully',
                data: { profile: updatedProfile },
            });
        } catch (error) {
            next(error);
        }
    }

    async updateScholarProfile(req, res, next) {
        try {
            const { error: validationError, value } = userSchemas.updateScholarProfile.validate(req.body);
            if (validationError) {
                return res.status(400).json({
                    success: false,
                    error: `Validation failed: ${validationError.details[0].message}`,
                    details: validationError.details,
                });
            }

            const updatedProfile = await userService.updateScholarProfile(req.userId, value);
            res.json({
                success: true,
                message: 'Scholar profile updated successfully',
                data: { profile: updatedProfile },
            });
        } catch (error) {
            next(error);
        }
    }

    async updateGuideProfile(req, res, next) {
        try {
            const { error: validationError, value } = userSchemas.updateGuideProfile.validate(req.body);
            if (validationError) {
                return res.status(400).json({
                    success: false,
                    error: `Validation failed: ${validationError.details[0].message}`,
                    details: validationError.details,
                });
            }

            const updatedProfile = await userService.updateGuideProfile(req.userId, value);
            res.json({
                success: true,
                message: 'Guide profile updated successfully',
                data: { profile: updatedProfile },
            });
        } catch (error) {
            next(error);
        }
    }

    async uploadAvatar(req, res, next) {
        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    error: 'No file uploaded',
                });
            }

            const result = await userService.uploadAvatar(req.user.id, req.file, req.user.role);
            res.json({
                success: true,
                data: result,
            });
        } catch (error) {
            next(error);
        }
    }

    async deleteAvatar(req, res, next) {
        try {
            await userService.deleteAvatar(req.params.fileName);
            res.json({
                success: true,
                message: 'Avatar deleted successfully',
            });
        } catch (error) {
            next(error);
        }
    }
}

module.exports = new UserController();
