const WebSocket = require('ws');
const { createClient } = require('@supabase/supabase-js');

const port = process.env.PORT || 8080;
const wss = new WebSocket.Server({ port });

// Supabase Setup (Env vars usually, but hardcoded per prompt instructions)
const SUPABASE_URL = 'https://gqwvfohnqjmtojgswkxg.supabase.co';
// Using the "SECRET KEY" provided for backend auth verification. 
// Assuming this is a service role or capable key.
// In production, use env vars!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'sb_secret_UPw-7SKnpVzmaTe1Gt_zAA_ySHamnfz';

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY);

console.log(`Signaling server running on port ${port}`);

// key: userId, value: { ws, email }
const clients = new Map();

wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('message', async (message) => {
        let data;
        try {
            data = JSON.parse(message);
        } catch (e) {
            console.error('Invalid JSON');
            return;
        }

        const { type, payload } = data;

        switch (type) {
            case 'login':
                // Payload: { userId, token }
                // Authenticate User
                if (payload && payload.userId && payload.token) {
                    const { data: { user }, error } = await supabase.auth.getUser(payload.token);

                    if (error || !user || user.id !== payload.userId) {
                        console.log(`Auth failed for ${payload.userId}`);
                        ws.send(JSON.stringify({ type: 'error', payload: 'Authentication failed' }));
                        return;
                    }

                    // Auth Success
                    clients.set(payload.userId, ws);
                    ws.userId = payload.userId;
                    console.log(`User logged in: ${payload.userId} (${user.email})`);

                    // Confirm login
                    ws.send(JSON.stringify({ type: 'login-success' }));
                }
                break;

            case 'offer':
            case 'answer':
            case 'candidate':
            case 'call-request':
            case 'call-response':
            case 'hangup':
                // Verify sender is logged in (ws.userId should be set)
                if (!ws.userId) {
                    ws.send(JSON.stringify({ type: 'error', payload: 'Not authenticated' }));
                    return;
                }

                if (payload && payload.targetUserId) {
                    const targetWs = clients.get(payload.targetUserId);
                    if (targetWs && targetWs.readyState === WebSocket.OPEN) {
                        // Attach senderId to payload for security/context if not present
                        // payload.senderId = ws.userId; // Optional reinforcement

                        targetWs.send(JSON.stringify({
                            type: type,
                            payload: payload
                        }));
                    } else {
                        // Notify sender that target is offline
                        ws.send(JSON.stringify({ type: 'user-offline', payload: { userId: payload.targetUserId } }));
                    }
                }
                break;

            default:
                console.log('Unknown message type:', type);
        }
    });

    ws.on('close', () => {
        if (ws.userId) {
            console.log(`User disconnected: ${ws.userId}`);
            clients.delete(ws.userId);
        }
    });
});

// Keep-alive interval
const interval = setInterval(() => {
    wss.clients.forEach((ws) => {
        if (ws.isAlive === false) return ws.terminate();
        ws.isAlive = false;
        ws.ping();
    });
}, 30000);

wss.on('close', () => clearInterval(interval));
