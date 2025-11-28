import express from 'express';
import axios from 'axios';
import jwt from 'jsonwebtoken';
import Message from '../models/message.js'; 

const router = express.Router();

const HF_MODEL_NAME = process.env.HF_MODEL || 'google/gemma-2b';
const HF_API_URL = `https://api-inference.huggingface.co/models/${HF_MODEL_NAME}`; 


// Middleware
function authMiddleware(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth) return res.status(401).json({ message: 'No token' });
    const token = auth.split(' ')[1];
    try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        req.userId = payload.id;
        next();
    } catch (err) {
        return res.status(401).json({ message: 'Invalid token' });
    }
}

// Utility Function
function rewriteResponse(original, prompt) {
    if (!original) return "Sorry, can't process that.";

    let text = original.trim();
    
    if (text.startsWith(prompt)) {
        text = text.substring(prompt.length).trim();
    }
    
    // Basic rewriter
    text = text.replace(/As an AI language model,?\s*/gi, '');
    text = text.replace(/I cannot/gi, "I might not be able to");
    text = text.replace(/I'm sorry/gi, "It seems");
    text = text.replace(/\bAI\b/gi, 'system');

    // Adding a humanizing prefix/suffix
    text = `Here's a short answer: ${text.trim()}`;
    return text;
}

// Routes
router.post('/ask', authMiddleware, async (req, res) => {
    const { prompt } = req.body;
    
    if (!prompt) return res.status(400).json({ reply: 'Prompt is required' });

    try {

        await Message.create({ userId: req.userId, role: 'user', text: prompt });

        const hfRes = await axios.post(
            HF_API_URL,
            { 
                inputs: prompt,
                parameters: {
                    max_new_tokens: 200, 
                    wait_for_model: true 
                }
            },
            { 
                headers: { 
                    Authorization: `Bearer ${process.env.HF_API_KEY}` 
                },
                timeout: 30000 
            }
        );

        let rawText = '';
        // Standard parsing for text generation: array of objects
        if (hfRes.data && Array.isArray(hfRes.data) && hfRes.data[0]?.generated_text) {
            rawText = hfRes.data[0].generated_text;
        } else if (hfRes.data?.generated_text) {
            // Fallback for single object response
            rawText = hfRes.data.generated_text;
        } 
        
        // 4. Clean and Rewrite
        const reply = rewriteResponse(rawText, prompt);

        // 5. Save bot message
        await Message.create({ userId: req.userId, role: 'bot', text: reply });

        res.json({ reply });
    } catch (err) {
        const status = err?.response?.status || 500;
        let replyMessage = 'Server error from AI.';

        if (status === 401) {
            replyMessage = 'AI Authentication Failed. Check your Hugging Face API Key and model endpoint.';
        } else if (status === 503) {
             replyMessage = 'AI model is loading or busy (503). Please try again in a few moments.';
        } else if (status === 404) {
             replyMessage = `AI model not found. Check if the model ID "${HF_MODEL_NAME}" is correct.`;
        }
        
        console.error(err?.response?.data || err.message);
        res.status(status).json({ reply: replyMessage });
    }
});

router.get('/history', authMiddleware, async (req, res) => {
    const msgs = await Message.find({ userId: req.userId }).sort({ createdAt: 1 });
    res.json({ messages: msgs });
});

export default router;