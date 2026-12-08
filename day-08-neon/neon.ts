import { defineConfig } from '@neon/config/v1';

export default defineConfig({ auth: true, aiGateway: true, buckets: { 'fitting-room-images': { access: 'private' } } });
