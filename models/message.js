import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    role: {type: String, enum: ['user', 'bot'], default: 'user'},
    text: { type: String },
    meta: { type: Object }
}, { timestamps: true });

export default mongoose.model('Message', messageSchema);
