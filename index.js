require('dotenv').config();
const { Client, GatewayIntentBits, AttachmentBuilder } = require('discord.js');
const { createCanvas, loadImage } = require('canvas');
const https = require('https');
const http = require('http');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// Fetch an image URL and return { buffer, type } or null
async function fetchImageBuffer(url) {
  return new Promise((resolve) => {
    try {
      if (!url) return resolve(null);
      if (url.startsWith('data:')) {
        const match = url.match(/^data:(.+);base64,(.*)$/);
        if (match) {
          const mime = match[1];
          const buf = Buffer.from(match[2], 'base64');
          return resolve({ buffer: buf, type: mime });
        }
        return resolve(null);
      }
      const parsed = new URL(url);
      const getter = parsed.protocol === 'https:' ? https.get : http.get;
      getter(url, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          const type = res.headers['content-type'] || null;
          return resolve({ buffer, type });
        });
        res.on('error', () => resolve(null));
      }).on('error', () => resolve(null));
    } catch (e) {
      return resolve(null);
    }
  });
}

async function bufferToImage(buffer, type) {
  try {
    return await loadImage(buffer);
  } catch (e) {
    try {
      const mime = type || 'image/png';
      const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`;
      return await loadImage(dataUrl);
    } catch {
      return null;
    }
  }
}

function hexToRgba(hex, alpha = 1) {
  if (!hex) return `rgba(0,0,0,${alpha})`;
  const h = hex.replace('#', '').trim();
  let r = 0, g = 0, b = 0;
  if (h.length === 3) {
    r = parseInt(h[0] + h[0], 16);
    g = parseInt(h[1] + h[1], 16);
    b = parseInt(h[2] + h[2], 16);
  } else if (h.length === 6) {
    r = parseInt(h.substring(0, 2), 16);
    g = parseInt(h.substring(2, 4), 16);
    b = parseInt(h.substring(4, 6), 16);
  } else {
    return `rgba(0,0,0,${alpha})`;
  }
  return `rgba(${r},${g},${b},${alpha})`;
}

async function createWelcomeImage(member) {
  const canvas = createCanvas(1024, 500);
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = process.env.BACKGROUND_COLOR || '#072146';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Dark blurred circles
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 0; i < 9; i++) {
    const x = Math.random() * canvas.width;
    const y = Math.random() * canvas.height;
    const r = Math.random() * 240 + 30;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Server icon (top-left)
  try {
    const serverIconUrl = process.env.SERVER_ICON_URL || member.guild.iconURL({ format: 'png', size: 256 });
    const srv = await fetchImageBuffer(serverIconUrl);
    if (srv && srv.buffer) {
      const img = await bufferToImage(srv.buffer, srv.type);
      if (img) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(110, 110, 90, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, 20, 20, 180, 180);
        ctx.restore();
      }
    }
  } catch (e) {
    console.error('server icon error', e?.message || e);
  }

  // Member avatar + golden ring
  try {
    const avatarUrl = member.user.displayAvatarURL({ format: 'png', size: 256, forceStatic: true });
    const av = await fetchImageBuffer(avatarUrl);
    if (av && av.buffer) {
      const img = await bufferToImage(av.buffer, av.type);
      if (img) {
        const cx = canvas.width - 180;
        const cy = canvas.height - 180;
        const avatarRadius = 85;

        // Draw avatar
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, avatarRadius, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(img, cx - avatarRadius, cy - avatarRadius, avatarRadius * 2, avatarRadius * 2);
        ctx.restore();

        // Yellow glowing ring
        const ringWidth = 10;
        const gradient = ctx.createRadialGradient(cx, cy, avatarRadius - ringWidth, cx, cy, avatarRadius + ringWidth);
        gradient.addColorStop(0, 'rgba(255, 215, 0, 0.8)');
        gradient.addColorStop(0.5, 'rgba(255, 215, 0, 0.6)');
        gradient.addColorStop(1, 'rgba(255, 215, 0, 0)');

        ctx.beginPath();
        ctx.arc(cx, cy, avatarRadius + ringWidth / 2, 0, Math.PI * 2);
        ctx.lineWidth = ringWidth;
        ctx.strokeStyle = gradient;
        ctx.stroke();
      }
    }
  } catch (e) {
    console.error('avatar error', e?.message || e);
  }

  // Members count
  ctx.font = '28px Sans';
  ctx.fillStyle = process.env.TEXT_COLOR || '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText(`Members: ${member.guild.memberCount}`, canvas.width - 30, 50);

  // Server name
  ctx.font = 'bold 48px Sans';
  ctx.fillStyle = process.env.TEXT_COLOR || '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(process.env.SERVER_NAME || member.guild.name, canvas.width / 2, 170);

  // Member username
  ctx.font = 'bold 32px Sans';
  ctx.fillStyle = process.env.TEXT_COLOR || '#ffffff';
  ctx.textAlign = 'left';
  ctx.fillText(member.user.tag, 120, canvas.height - 40);

  return new AttachmentBuilder(canvas.toBuffer(), { name: 'welcome.png' });
}

client.on('ready', () => {
  console.log(`Logged in as ${client.user.tag}`);
});

client.on('guildMemberAdd', async (member) => {
  try {
    const welcomeChannelId = process.env.WELCOME_CHANNEL_ID;
    if (!welcomeChannelId) return;
    const ch = member.guild.channels.cache.get(welcomeChannelId);
    if (!ch) return;
    const img = await createWelcomeImage(member);
    const welcomeText = `${process.env.WELCOME_MESSAGE || 'Welcome to the server!'} ${member}`;
    await ch.send({ content: welcomeText, files: [img] });
  } catch (e) {
    console.error('welcome send error', e?.message || e);
  }
});

// Command to test manually
client.on('messageCreate', async (message) => {
  try {
    if (message.author.bot) return;
    const content = message.content.trim();
    if (content === '!testwelcome') {
      const member = message.member || (await message.guild.members.fetch(message.author.id));
      const img = await createWelcomeImage(member);
      const welcomeText = `${process.env.WELCOME_MESSAGE || 'Welcome!'} ${member}`;
      await message.channel.send({ content: welcomeText, files: [img] });
    }
  } catch (e) {
    console.error('testwelcome error', e?.message || e);
  }
});

client.login(process.env.DISCORD_TOKEN);