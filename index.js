require('dotenv').config();

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const TelegramBot = require('node-telegram-bot-api');

const execFileAsync = promisify(execFile);

const TELEGRAM_TOKEN = process.env.TELEGRAM_TOKEN;
const AUDIO_TAG_API_KEY = process.env.AUDIO_TAG_API_KEY;
const REQUIRED_CHANNEL = process.env.REQUIRED_CHANNEL || '';
const YTDLP_PATH = path.resolve(process.env.YTDLP_PATH || '.\\tools\\yt-dlp.exe');
const FFMPEG_PATH = path.resolve(process.env.FFMPEG_PATH || '.\\tools\\bin\\ffmpeg.exe');
const OWNER_CHAT_ID = process.env.OWNER_CHAT_ID || '';
const EXTRA_ADMIN_IDS = (process.env.ADMIN_CHAT_IDS || '')
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const ADMIN_IDS = new Set([OWNER_CHAT_ID, ...EXTRA_ADMIN_IDS].filter(Boolean));

const ACCESS_MODE = (process.env.ACCESS_MODE || 'open').trim().toLowerCase();
const BLACKLIST_IDS = new Set(
  (process.env.BLACKLIST_CHAT_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
);
const WHITELIST_IDS = new Set(
  (process.env.WHITELIST_CHAT_IDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
);

const DATA_FILE = path.join(__dirname, 'bot-data.json');

if (!TELEGRAM_TOKEN) {
  throw new Error('TELEGRAM_TOKEN not found. Add it to .env');
}

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });
const userSessions = new Map();
const broadcastState = new Map();

const taskQueue = [];
let queueBusy = false;

const allowedDomains = [
  'youtube.com', 'youtu.be',
  'instagram.com', 'www.instagram.com', 'm.instagram.com',
  'tiktok.com', 'www.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com',
  'facebook.com', 'fb.watch',
  'x.com', 'twitter.com',
  'threads.net', 'www.threads.net',
  'pinterest.com', 'pin.it',
  'vimeo.com',
  'dailymotion.com',
  'likee.video', 'www.likee.video'
];

const MENU_TEXT = {
  en: {
    help: 'Help',
    about: 'About',
    language: 'Language',
    admin: 'Admin Panel'
  },
  uz: {
    help: 'Yordam',
    about: 'Bot Haqida',
    language: 'Til',
    admin: 'Admin Panel'
  },
  ru: {
    help: 'Помощь',
    about: 'О Боте',
    language: 'Язык',
    admin: 'Админ Панель'
  }
};

const TEXT = {
  en: {
    welcome: 'Assalomu aleykum.\nSend a link and I will download it in HD automatically.',
    help: 'How to use:\n1. Send a link\n2. Bot downloads the video in HD automatically\n3. Use the music button under the video if needed',
    about: 'About the Bot\n\nCreator: Ulug\'bek Xoldarov\nYear of Birth: 2010\nContact: @cswuz\n\nWhat this bot can do:\n- Downloads videos from social media\n- Finds music in videos\n- Works with YouTube, Instagram, TikTok, Facebook, and X / Twitter links',
    sendLink: 'Send a video link.',
    sendLinkFirst: 'Send a link first.',
    invalidLink: 'Send a valid supported link.',
    chooseLanguage: 'Choose language.',
    languageUpdated: 'Language updated.',
    joinFirst: 'To use this bot, you need to join our channel first.',
    joinStill: 'You still need to join the channel.',
    joinOk: 'Subscription confirmed.',
    blocked: 'You are blocked from using this bot.',
    whitelistOnly: 'This bot is currently available only for approved users.',
    downloading: 'Downloading in HD...',
    processing: 'Processing...',
    searchingTrack: 'Searching for track...',
    preparingAudio: 'Preparing audio sample...',
    done: 'Done.',
    noMusic: 'Music not found.',
    queueAdded: 'Added to queue. Position: {position}',
    queueStarted: 'Your request is now being processed.',
    adminOnly: 'Admin only.',
    adminChoose: 'Choose an admin action.',
    broadcastAsk: 'Send the broadcast text. Use /cancel to stop.',
    broadcastCancelled: 'Broadcast cancelled.',
    broadcastDone: 'Broadcast complete. Sent: {sent}, Failed: {failed}',
    statsTitle: 'Statistics',
    daily: 'Daily',
    weekly: 'Weekly',
    overall: 'Overall',
    users: 'Users',
    downloads: 'Downloads',
    musicSearches: 'Music searches',
    broadcasts: 'Broadcasts',
    menu: 'Menu',
    statsButton: 'Statistics',
    broadcastButton: 'Broadcast',
    findMusic: 'Find Music',
    trackFound: 'Track found',
    title: 'Title',
    artist: 'Artist',
    album: 'Album',
    duration: 'Duration',
    errorPrivate: 'This Instagram reel is private or unavailable.',
    errorUnavailable: 'Video not available.',
    errorMusic: 'Music not found.',
    errorFfmpeg: 'FFmpeg is missing or not configured correctly.',
    errorApiKey: 'Music API key is missing.',
    errorNetwork: 'Network error. Please try again later.',
    errorGeneric: 'Something went wrong. Please try again.',
    promptBroadcastEmpty: 'Broadcast text cannot be empty.',
    inlineTitle: 'Open bot to download in HD',
    inlineDescription: 'Open the bot and continue there',
    inlineMessage: 'Open the bot and send your link there.'
  },
  uz: {
    welcome: 'Assalomu aleykum.\nLink yuboring, video avtomatik HD formatda yuklanadi.',
    help: 'Qanday ishlatiladi:\n1. Link yuboring\n2. Bot videoni avtomatik HD formatda yuklaydi\n3. Kerak bo\'lsa videoning tagidagi musiqa tugmasini bosing',
    about: 'Bot haqida\n\nYaratuvchi: Ulug\'bek Xoldarov\nTug\'ilgan yili: 2010\nBog\'lanish: @cswuz\n\nBot nimalar qila oladi:\n- Ijtimoiy tarmoqlardan video yuklaydi\n- Videodagi musiqani topadi\n- YouTube, Instagram, TikTok, Facebook va X / Twitter linklari bilan ishlaydi',
    sendLink: 'Video link yuboring.',
    sendLinkFirst: 'Avval link yuboring.',
    invalidLink: 'Qo\'llab-quvvatlanadigan to\'g\'ri link yuboring.',
    chooseLanguage: 'Tilni tanlang.',
    languageUpdated: 'Til yangilandi.',
    joinFirst: 'Botdan foydalanish uchun avval kanalga obuna bo\'ling.',
    joinStill: 'Hali kanalga obuna bo\'lishingiz kerak.',
    joinOk: 'Obuna tasdiqlandi.',
    blocked: 'Siz bu botdan foydalanishdan bloklangansiz.',
    whitelistOnly: 'Hozircha bu botdan faqat ruxsat berilgan userlar foydalana oladi.',
    downloading: 'HD formatda yuklanmoqda...',
    processing: 'Qayta ishlanmoqda...',
    searchingTrack: 'Musiqa qidirilmoqda...',
    preparingAudio: 'Audio namuna tayyorlanmoqda...',
    done: 'Tayyor.',
    noMusic: 'Musiqa topilmadi.',
    queueAdded: 'Navbatga qo\'shildi. O\'rningiz: {position}',
    queueStarted: 'So\'rovingiz endi ishlanmoqda.',
    adminOnly: 'Faqat admin uchun.',
    adminChoose: 'Admin amalini tanlang.',
    broadcastAsk: 'Broadcast matnini yuboring. Bekor qilish uchun /cancel yuboring.',
    broadcastCancelled: 'Broadcast bekor qilindi.',
    broadcastDone: 'Broadcast tugadi. Yuborildi: {sent}, Xato: {failed}',
    statsTitle: 'Statistika',
    daily: 'Kunlik',
    weekly: 'Haftalik',
    overall: 'Umumiy',
    users: 'Foydalanuvchilar',
    downloads: 'Yuklashlar',
    musicSearches: 'Musiqa qidirish',
    broadcasts: 'Broadcastlar',
    menu: 'Menyu',
    statsButton: 'Statistika',
    broadcastButton: 'Broadcast',
    findMusic: 'Musiqani Topish',
    trackFound: 'Musiqa topildi',
    title: 'Nomi',
    artist: 'Ijrochi',
    album: 'Albom',
    duration: 'Davomiyligi',
    errorPrivate: 'Bu Instagram reel private yoki mavjud emas.',
    errorUnavailable: 'Video mavjud emas.',
    errorMusic: 'Musiqa topilmadi.',
    errorFfmpeg: 'FFmpeg topilmadi yoki noto\'g\'ri sozlangan.',
    errorApiKey: 'Music API key kiritilmagan.',
    errorNetwork: 'Tarmoq xatosi. Keyinroq qayta urinib ko\'ring.',
    errorGeneric: 'Xatolik yuz berdi. Qayta urinib ko\'ring.',
    promptBroadcastEmpty: 'Broadcast matni bo\'sh bo\'lmasligi kerak.',
    inlineTitle: 'Botni ochib HD yuklash',
    inlineDescription: 'Botni ochib davom eting',
    inlineMessage: 'Botni ochib linkni o\'sha yerga yuboring.'
  },
  ru: {
    welcome: 'Assalomu aleykum.\nОтправьте ссылку, и видео автоматически загрузится в HD.',
    help: 'Как пользоваться:\n1. Отправьте ссылку\n2. Бот автоматически скачает видео в HD\n3. При необходимости нажмите кнопку музыки под видео',
    about: 'О боте\n\nСоздатель: Ulug\'bek Xoldarov\nГод рождения: 2010\nКонтакт: @cswuz\n\nЧто умеет бот:\n- Скачивает видео из соцсетей\n- Находит музыку в видео\n- Работает со ссылками YouTube, Instagram, TikTok, Facebook и X / Twitter',
    sendLink: 'Отправьте ссылку на видео.',
    sendLinkFirst: 'Сначала отправьте ссылку.',
    invalidLink: 'Отправьте корректную поддерживаемую ссылку.',
    chooseLanguage: 'Выберите язык.',
    languageUpdated: 'Язык обновлен.',
    joinFirst: 'Чтобы пользоваться ботом, сначала подпишитесь на канал.',
    joinStill: 'Вам все еще нужно подписаться на канал.',
    joinOk: 'Подписка подтверждена.',
    blocked: 'Вы заблокированы в этом боте.',
    whitelistOnly: 'Сейчас бот доступен только одобренным пользователям.',
    downloading: 'Скачивание в HD...',
    processing: 'Обработка...',
    searchingTrack: 'Поиск трека...',
    preparingAudio: 'Подготовка аудиофрагмента...',
    done: 'Готово.',
    noMusic: 'Музыка не найдена.',
    queueAdded: 'Добавлено в очередь. Позиция: {position}',
    queueStarted: 'Ваш запрос теперь обрабатывается.',
    adminOnly: 'Только для администратора.',
    adminChoose: 'Выберите действие администратора.',
    broadcastAsk: 'Отправьте текст рассылки. Для отмены используйте /cancel.',
    broadcastCancelled: 'Рассылка отменена.',
    broadcastDone: 'Рассылка завершена. Отправлено: {sent}, Ошибки: {failed}',
    statsTitle: 'Статистика',
    daily: 'За день',
    weekly: 'За неделю',
    overall: 'Общая',
    users: 'Пользователи',
    downloads: 'Скачивания',
    musicSearches: 'Поиск музыки',
    broadcasts: 'Рассылки',
    menu: 'Меню',
    statsButton: 'Статистика',
    broadcastButton: 'Рассылка',
    findMusic: 'Найти Музыку',
    trackFound: 'Трек найден',
    title: 'Название',
    artist: 'Исполнитель',
    album: 'Альбом',
    duration: 'Длительность',
    errorPrivate: 'Этот Instagram reel приватный или недоступен.',
    errorUnavailable: 'Видео недоступно.',
    errorMusic: 'Музыка не найдена.',
    errorFfmpeg: 'FFmpeg не найден или настроен неправильно.',
    errorApiKey: 'Music API key не указан.',
    errorNetwork: 'Ошибка сети. Попробуйте позже.',
    errorGeneric: 'Что-то пошло не так. Попробуйте еще раз.',
    promptBroadcastEmpty: 'Текст рассылки не может быть пустым.',
    inlineTitle: 'Открыть бота для HD загрузки',
    inlineDescription: 'Откройте бота и продолжайте там',
    inlineMessage: 'Откройте бота и отправьте ссылку туда.'
  }
};

function baseData() {
  return {
    users: {},
    stats: {
      totals: { downloads: 0, musicSearches: 0, broadcasts: 0, users: 0 },
      perDay: {}
    }
  };
}

function mergeData(data) {
  const merged = baseData();
  if (data && typeof data === 'object') {
    merged.users = data.users && typeof data.users === 'object' ? data.users : {};
    merged.stats.totals = {
      ...merged.stats.totals,
      ...(data.stats && data.stats.totals ? data.stats.totals : {}),
      users: Object.keys(merged.users).length
    };
    merged.stats.perDay = data.stats && data.stats.perDay && typeof data.stats.perDay === 'object'
      ? data.stats.perDay
      : {};
  }
  return merged;
}

function loadData() {
  try {
    if (!fs.existsSync(DATA_FILE)) return baseData();
    return mergeData(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch {
    return baseData();
  }
}

let db = loadData();

function saveData() {
  db.stats.totals.users = Object.keys(db.users).length;
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2), 'utf8');
}

function currentDayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function getDayStats(dayKey) {
  if (!db.stats.perDay[dayKey]) {
    db.stats.perDay[dayKey] = { users: 0, downloads: 0, musicSearches: 0, broadcasts: 0 };
  }
  return db.stats.perDay[dayKey];
}

function incrementStat(field, amount = 1) {
  db.stats.totals[field] = (db.stats.totals[field] || 0) + amount;
  const dayStats = getDayStats(currentDayKey());
  dayStats[field] = (dayStats[field] || 0) + amount;
  saveData();
}

function ensureUser(chatId, user) {
  const key = String(chatId);
  if (!db.users[key]) {
    db.users[key] = {
      id: chatId,
      username: user?.username || '',
      firstName: user?.first_name || '',
      language: 'uz',
      joinedAt: new Date().toISOString()
    };
    incrementStat('users', 1);
    return;
  }

  db.users[key].username = user?.username || db.users[key].username;
  db.users[key].firstName = user?.first_name || db.users[key].firstName;
  saveData();
}

function getLanguage(chatId) {
  return db.users[String(chatId)]?.language || 'uz';
}

function setLanguage(chatId, language) {
  if (db.users[String(chatId)]) {
    db.users[String(chatId)].language = language;
    saveData();
  }
}

function t(chatId, key, vars = {}) {
  const language = getLanguage(chatId);
  let value = TEXT[language]?.[key] || TEXT.uz[key] || key;
  for (const [name, replacement] of Object.entries(vars)) {
    value = value.replaceAll(`{${name}}`, String(replacement));
  }
  return value;
}

function menuLabel(chatId, key) {
  const language = getLanguage(chatId);
  return MENU_TEXT[language]?.[key] || MENU_TEXT.uz[key] || key;
}

function isAdmin(chatId) {
  return ADMIN_IDS.has(String(chatId));
}

function isBlocked(chatId) {
  return BLACKLIST_IDS.has(String(chatId));
}

function isAllowed(chatId) {
  const key = String(chatId);
  if (isAdmin(chatId)) return true;
  if (BLACKLIST_IDS.has(key)) return false;
  if (ACCESS_MODE === 'whitelist') {
    return WHITELIST_IDS.has(key);
  }
  return true;
}

async function ensureAccess(chatId) {
  if (isBlocked(chatId)) {
    await bot.sendMessage(chatId, t(chatId, 'blocked'));
    return false;
  }

  if (!isAllowed(chatId)) {
    await bot.sendMessage(chatId, t(chatId, 'whitelistOnly'));
    return false;
  }

  return true;
}

function getSession(chatId) {
  if (!userSessions.has(chatId)) {
    userSessions.set(chatId, {});
  }
  return userSessions.get(chatId);
}

function rememberUrl(chatId, url) {
  getSession(chatId).url = url;
}

function getRememberedUrl(chatId) {
  return getSession(chatId).url || null;
}

function mainMenuKeyboard(chatId) {
  const rows = [
    [menuLabel(chatId, 'language')],
    [menuLabel(chatId, 'help'), menuLabel(chatId, 'about')]
  ];

  if (isAdmin(chatId)) {
    rows.push([menuLabel(chatId, 'admin')]);
  }

  return {
    keyboard: rows,
    resize_keyboard: true,
    is_persistent: true
  };
}

function postVideoKeyboard(chatId) {
  return {
    inline_keyboard: [
      [{ text: t(chatId, 'findMusic'), callback_data: 'find_music' }]
    ]
  };
}

function languageKeyboard() {
  return {
    inline_keyboard: [[
      { text: 'O\'zbekcha', callback_data: 'lang_uz' },
      { text: 'English', callback_data: 'lang_en' },
      { text: 'Русский', callback_data: 'lang_ru' }
    ]]
  };
}

function adminKeyboard(chatId) {
  return {
    inline_keyboard: [
      [
        { text: t(chatId, 'statsButton'), callback_data: 'admin_stats' },
        { text: t(chatId, 'broadcastButton'), callback_data: 'admin_broadcast' }
      ],
      [{ text: t(chatId, 'menu'), callback_data: 'open_menu' }]
    ]
  };
}

function joinChannelKeyboard() {
  const channelUrl = REQUIRED_CHANNEL.startsWith('@')
    ? `https://t.me/${REQUIRED_CHANNEL.slice(1)}`
    : `https://t.me/${REQUIRED_CHANNEL}`;

  return {
    inline_keyboard: [
      [{ text: 'Join Channel', url: channelUrl }],
      [{ text: 'Check Subscription', callback_data: 'check_subscription' }]
    ]
  };
}

function createWorkDir() {
  const jobId = crypto.randomUUID();
  const dir = path.join(os.tmpdir(), `tg-media-bot-${jobId}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

async function cleanupDir(dir) {
  if (!dir) return;
  await fs.promises.rm(dir, { recursive: true, force: true });
}

function isSupportedUrl(text) {
  try {
    const url = new URL(text.trim());
    return allowedDomains.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

async function isUserSubscribed(userId) {
  if (!REQUIRED_CHANNEL) return true;
  try {
    const member = await bot.getChatMember(REQUIRED_CHANNEL, userId);
    return ['creator', 'administrator', 'member'].includes(member.status);
  } catch (error) {
    console.error('SUBSCRIPTION CHECK ERROR:', error.message);
    return false;
  }
}

async function ensureSubscription(chatId, userId) {
  const subscribed = await isUserSubscribed(userId);
  if (subscribed) return true;

  await bot.sendMessage(chatId, t(chatId, 'joinFirst'), {
    reply_markup: joinChannelKeyboard()
  });

  return false;
}

async function sendMenu(chatId, text = t(chatId, 'welcome')) {
  await bot.sendMessage(chatId, text, { reply_markup: mainMenuKeyboard(chatId) });
}

async function promptForLink(chatId) {
  await bot.sendMessage(chatId, t(chatId, 'sendLink'), {
    reply_markup: mainMenuKeyboard(chatId)
  });
}

async function sendProgress(chatId, text) {
  return bot.sendMessage(chatId, text);
}

async function updateProgress(chatId, messageId, text) {
  try {
    await bot.editMessageText(text, { chat_id: chatId, message_id: messageId });
  } catch {
    await bot.sendMessage(chatId, text);
  }
}

async function runYtDlp(args, workDir) {
  const finalArgs = ['--ffmpeg-location', path.dirname(FFMPEG_PATH), ...args];
  return execFileAsync(YTDLP_PATH, finalArgs, {
    cwd: workDir,
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 20
  });
}

async function runFfmpeg(args, workDir) {
  return execFileAsync(FFMPEG_PATH, args, {
    cwd: workDir,
    windowsHide: true,
    maxBuffer: 1024 * 1024 * 20
  });
}

async function fetchMediaInfo(url, workDir) {
  const { stdout } = await runYtDlp(['--dump-single-json', '--no-playlist', url], workDir);
  return JSON.parse(stdout);
}

function buildCaption(chatId, info) {
  if (!info?.duration) return '';
  return `${t(chatId, 'duration')}: ${Math.round(info.duration)} sec`;
}

function resolveHdFormat() {
  return 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best';
}

async function downloadVideo(url, workDir) {
  const outputTemplate = path.join(workDir, 'video.%(ext)s');

  await runYtDlp([
    '--no-playlist',
    '-f', resolveHdFormat(),
    '--merge-output-format', 'mp4',
    '-o', outputTemplate,
    url
  ], workDir);

  const files = await fs.promises.readdir(workDir);
  const fileName = files.find((item) => item.startsWith('video.'));

  if (!fileName) {
    throw new Error('Video file not found.');
  }

  return path.join(workDir, fileName);
}

async function createMusicSample(url, workDir) {
  const sourceVideo = await downloadVideo(url, workDir);
  const samplePath = path.join(workDir, 'sample.mp3');
  await runFfmpeg(['-y', '-i', sourceVideo, '-t', '25', '-vn', '-acodec', 'mp3', samplePath], workDir);
  return samplePath;
}

async function identifyMusic(samplePath) {
  if (!AUDIO_TAG_API_KEY) {
    throw new Error('AUDIO_TAG_API_KEY is missing.');
  }

  const form = new FormData();
  form.append('api_token', AUDIO_TAG_API_KEY);
  form.append('return', 'spotify,apple_music,deezer');

  const audioBuffer = await fs.promises.readFile(samplePath);
  form.append('file', new Blob([audioBuffer]), 'sample.mp3');

  const response = await fetch('https://api.audd.io/', {
    method: 'POST',
    body: form
  });

  if (!response.ok) {
    throw new Error(`AudD request failed: ${response.status}`);
  }

  const data = await response.json();
  return data.result || null;
}

function buildMusicMessage(chatId, result) {
  const lines = [
    t(chatId, 'trackFound'),
    `${t(chatId, 'title')}: ${result.title || 'Unknown'}`,
    `${t(chatId, 'artist')}: ${result.artist || 'Unknown'}`
  ];

  if (result.album) {
    lines.push(`${t(chatId, 'album')}: ${result.album}`);
  }

  return lines.join('\n');
}

function getMusicPreviewUrl(result) {
  return result.apple_music?.previews?.[0]?.url
    || result.spotify?.preview_url
    || result.deezer?.preview
    || result.preview_url
    || null;
}

function buildMusicResultKeyboard(result) {
  const rows = [];
  const serviceButtons = [];

  if (result.spotify?.external_urls?.spotify) {
    serviceButtons.push({ text: 'Spotify', url: result.spotify.external_urls.spotify });
  }
  if (result.apple_music?.url) {
    serviceButtons.push({ text: 'Apple Music', url: result.apple_music.url });
  }
  if (result.deezer?.link) {
    serviceButtons.push({ text: 'Deezer', url: result.deezer.link });
  }
  if (serviceButtons.length) {
    rows.push(serviceButtons.slice(0, 3));
  }

  return { inline_keyboard: rows };
}

function classifyError(chatId, error) {
  const message = String(error?.message || '').toLowerCase();

  if (message.includes('audio_tag_api_key')) return t(chatId, 'errorApiKey');
  if (message.includes('ffmpeg')) return t(chatId, 'errorFfmpeg');
  if (message.includes('private')) return t(chatId, 'errorPrivate');
  if (message.includes('login required')) return t(chatId, 'errorPrivate');
  if (message.includes('not available')) return t(chatId, 'errorUnavailable');
  if (message.includes('unable to download api page')) return t(chatId, 'errorUnavailable');
  if (message.includes('unable to extract')) return t(chatId, 'errorUnavailable');
  if (message.includes('fetch failed')) return t(chatId, 'errorNetwork');
  if (message.includes('econnrefused')) return t(chatId, 'errorNetwork');
  if (message.includes('etimedout')) return t(chatId, 'errorNetwork');

  return t(chatId, 'errorGeneric');
}

async function handleVideo(chatId, url) {
  const workDir = createWorkDir();
  let progress;

  try {
    progress = await sendProgress(chatId, t(chatId, 'downloading'));
    await bot.sendChatAction(chatId, 'upload_video');

    const info = await fetchMediaInfo(url, workDir);
    await updateProgress(chatId, progress.message_id, t(chatId, 'processing'));

    const filePath = await downloadVideo(url, workDir);
    const caption = buildCaption(chatId, info);

    await bot.sendVideo(chatId, filePath, {
      caption: caption || undefined,
      reply_markup: postVideoKeyboard(chatId)
    });

    incrementStat('downloads');
    await updateProgress(chatId, progress.message_id, t(chatId, 'done'));
  } finally {
    await cleanupDir(workDir);
  }
}

async function handleMusicFind(chatId, url) {
  const workDir = createWorkDir();
  let progress;

  try {
    progress = await sendProgress(chatId, t(chatId, 'preparingAudio'));

    const samplePath = await createMusicSample(url, workDir);
    await updateProgress(chatId, progress.message_id, t(chatId, 'searchingTrack'));

    const result = await identifyMusic(samplePath);
    if (!result) {
      await updateProgress(chatId, progress.message_id, t(chatId, 'noMusic'));
      await bot.sendMessage(chatId, t(chatId, 'noMusic'));
      return;
    }

    incrementStat('musicSearches');
    await updateProgress(chatId, progress.message_id, t(chatId, 'done'));

    const previewUrl = getMusicPreviewUrl(result);
    const replyMarkup = buildMusicResultKeyboard(result);
    const hasButtons = replyMarkup.inline_keyboard.length > 0;

    if (previewUrl) {
      await bot.sendAudio(chatId, previewUrl, {
        caption: buildMusicMessage(chatId, result),
        title: result.title || undefined,
        performer: result.artist || undefined,
        reply_markup: hasButtons ? replyMarkup : undefined
      });
      return;
    }

    await bot.sendMessage(chatId, buildMusicMessage(chatId, result), {
      reply_markup: hasButtons ? replyMarkup : undefined
    });
  } finally {
    await cleanupDir(workDir);
  }
}

async function withStoredUrl(chatId, handler) {
  const url = getRememberedUrl(chatId);
  if (!url) {
    await bot.sendMessage(chatId, t(chatId, 'sendLinkFirst'), {
      reply_markup: mainMenuKeyboard(chatId)
    });
    return;
  }
  await handler(url);
}

function processQueue() {
  if (queueBusy || taskQueue.length === 0) return;

  queueBusy = true;
  const job = taskQueue.shift();

  Promise.resolve()
    .then(async () => {
      await bot.sendMessage(job.chatId, t(job.chatId, 'queueStarted'));
      await job.run();
      job.resolve();
    })
    .catch(async (error) => {
      console.error('QUEUE TASK ERROR:', error);
      try {
        await bot.sendMessage(job.chatId, classifyError(job.chatId, error), {
          reply_markup: mainMenuKeyboard(job.chatId)
        });
      } catch {}
      job.reject(error);
    })
    .finally(() => {
      queueBusy = false;
      processQueue();
    });
}

function enqueueTask(chatId, run) {
  return new Promise((resolve, reject) => {
    const task = { chatId, run, resolve, reject };
    taskQueue.push(task);

    const position = taskQueue.length + (queueBusy ? 1 : 0);
    if (position > 1) {
      bot.sendMessage(chatId, t(chatId, 'queueAdded', { position })).catch(() => {});
    }

    processQueue();
  });
}

function getRecentStats(days) {
  const result = { users: 0, downloads: 0, musicSearches: 0, broadcasts: 0 };

  for (let index = 0; index < days; index += 1) {
    const date = new Date();
    date.setDate(date.getDate() - index);
    const stats = db.stats.perDay[currentDayKey(date)] || {};

    result.users += stats.users || 0;
    result.downloads += stats.downloads || 0;
    result.musicSearches += stats.musicSearches || 0;
    result.broadcasts += stats.broadcasts || 0;
  }

  return result;
}

function buildStatsMessage(chatId) {
  const daily = getRecentStats(1);
  const weekly = getRecentStats(7);
  const overall = {
    users: Object.keys(db.users).length,
    downloads: db.stats.totals.downloads || 0,
    musicSearches: db.stats.totals.musicSearches || 0,
    broadcasts: db.stats.totals.broadcasts || 0
  };

  return [
    t(chatId, 'statsTitle'),
    '',
    `${t(chatId, 'daily')}:`,
    `${t(chatId, 'users')}: ${daily.users}`,
    `${t(chatId, 'downloads')}: ${daily.downloads}`,
    `${t(chatId, 'musicSearches')}: ${daily.musicSearches}`,
    `${t(chatId, 'broadcasts')}: ${daily.broadcasts}`,
    '',
    `${t(chatId, 'weekly')}:`,
    `${t(chatId, 'users')}: ${weekly.users}`,
    `${t(chatId, 'downloads')}: ${weekly.downloads}`,
    `${t(chatId, 'musicSearches')}: ${weekly.musicSearches}`,
    `${t(chatId, 'broadcasts')}: ${weekly.broadcasts}`,
    '',
    `${t(chatId, 'overall')}:`,
    `${t(chatId, 'users')}: ${overall.users}`,
    `${t(chatId, 'downloads')}: ${overall.downloads}`,
    `${t(chatId, 'musicSearches')}: ${overall.musicSearches}`,
    `${t(chatId, 'broadcasts')}: ${overall.broadcasts}`,
    '',
    `Queue: ${taskQueue.length + (queueBusy ? 1 : 0)}`
  ].join('\n');
}

async function sendAdminPanel(chatId) {
  if (!isAdmin(chatId)) {
    await bot.sendMessage(chatId, t(chatId, 'adminOnly'));
    return;
  }

  await bot.sendMessage(chatId, t(chatId, 'adminChoose'), {
    reply_markup: adminKeyboard(chatId)
  });
}

async function startBroadcast(chatId) {
  if (!isAdmin(chatId)) {
    await bot.sendMessage(chatId, t(chatId, 'adminOnly'));
    return;
  }

  broadcastState.set(chatId, { waiting: true });
  await bot.sendMessage(chatId, t(chatId, 'broadcastAsk'), {
    reply_markup: mainMenuKeyboard(chatId)
  });
}

async function runBroadcast(chatId, text) {
  const userIds = Object.keys(db.users);
  let sent = 0;
  let failed = 0;

  for (const userId of userIds) {
    try {
      await bot.sendMessage(userId, text);
      sent += 1;
    } catch {
      failed += 1;
    }
  }

  broadcastState.delete(chatId);
  incrementStat('broadcasts');

  await bot.sendMessage(chatId, t(chatId, 'broadcastDone', { sent, failed }), {
    reply_markup: adminKeyboard(chatId)
  });
}

bot.onText(/\/start/, async (msg) => {
  ensureUser(msg.chat.id, msg.from);
  if (!(await ensureAccess(msg.chat.id))) return;
  if (!(await ensureSubscription(msg.chat.id, msg.from.id))) return;
  await sendMenu(msg.chat.id);
});

bot.onText(/\/help/, async (msg) => {
  ensureUser(msg.chat.id, msg.from);
  if (!(await ensureAccess(msg.chat.id))) return;
  if (!(await ensureSubscription(msg.chat.id, msg.from.id))) return;
  await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'help'), {
    reply_markup: mainMenuKeyboard(msg.chat.id)
  });
});

bot.onText(/\/cancel/, async (msg) => {
  if (broadcastState.has(msg.chat.id)) {
    broadcastState.delete(msg.chat.id);
    await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'broadcastCancelled'), {
      reply_markup: mainMenuKeyboard(msg.chat.id)
    });
  }
});

bot.onText(/\/music(?:\s+(.+))?/, async (msg, match) => {
  ensureUser(msg.chat.id, msg.from);
  if (!(await ensureAccess(msg.chat.id))) return;
  if (!(await ensureSubscription(msg.chat.id, msg.from.id))) return;

  const url = match[1]?.trim() || getRememberedUrl(msg.chat.id);
  if (!url || !isSupportedUrl(url)) {
    await promptForLink(msg.chat.id);
    return;
  }

  rememberUrl(msg.chat.id, url);
  enqueueTask(msg.chat.id, () => handleMusicFind(msg.chat.id, url)).catch(() => {});
});

bot.on('inline_query', async (query) => {
  const text = (query.query || '').trim();

  const results = [{
    type: 'article',
    id: 'open-bot',
    title: TEXT.uz.inlineTitle,
    description: TEXT.uz.inlineDescription,
    input_message_content: {
      message_text: TEXT.uz.inlineMessage
    }
  }];

  if (text && isSupportedUrl(text)) {
    results[0] = {
      type: 'article',
      id: 'open-bot-link',
      title: TEXT.uz.inlineTitle,
      description: text,
      input_message_content: {
        message_text: `${TEXT.uz.inlineMessage}\n\n${text}`
      }
    };
  }

  try {
    await bot.answerInlineQuery(query.id, results, {
      cache_time: 0,
      is_personal: true
    });
  } catch (error) {
    console.error('INLINE ERROR:', error.message);
  }
});

bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  const userId = query.from.id;

  ensureUser(chatId, query.from);
  await bot.answerCallbackQuery(query.id);

  if (!(await ensureAccess(chatId))) return;

  if (query.data === 'check_subscription') {
    const subscribed = await isUserSubscribed(userId);
    if (subscribed) {
      await bot.sendMessage(chatId, t(chatId, 'joinOk'), {
        reply_markup: mainMenuKeyboard(chatId)
      });
      return;
    }

    await bot.sendMessage(chatId, t(chatId, 'joinStill'), {
      reply_markup: joinChannelKeyboard()
    });
    return;
  }

  if (!(await ensureSubscription(chatId, userId))) return;

  if (query.data === 'open_menu') {
    await sendMenu(chatId);
    return;
  }

  if (query.data === 'find_music') {
    await withStoredUrl(chatId, async (url) => {
      enqueueTask(chatId, () => handleMusicFind(chatId, url)).catch(() => {});
    });
    return;
  }

  if (query.data.startsWith('lang_')) {
    const language = query.data.replace('lang_', '');
    setLanguage(chatId, language);
    await bot.sendMessage(chatId, t(chatId, 'languageUpdated'), {
      reply_markup: mainMenuKeyboard(chatId)
    });
    return;
  }

  if (query.data === 'admin_stats') {
    if (!isAdmin(chatId)) {
      await bot.sendMessage(chatId, t(chatId, 'adminOnly'));
      return;
    }

    await bot.sendMessage(chatId, buildStatsMessage(chatId), {
      reply_markup: adminKeyboard(chatId)
    });
    return;
  }

  if (query.data === 'admin_broadcast') {
    await startBroadcast(chatId);
  }
});

bot.on('message', async (msg) => {
  if (!msg.text) return;
  if (msg.text.startsWith('/')) return;

  ensureUser(msg.chat.id, msg.from);
  if (!(await ensureAccess(msg.chat.id))) return;
  if (!(await ensureSubscription(msg.chat.id, msg.from.id))) return;

  const text = msg.text.trim();

  if (broadcastState.get(msg.chat.id)?.waiting) {
    if (!text) {
      await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'promptBroadcastEmpty'));
      return;
    }
    await runBroadcast(msg.chat.id, text);
    return;
  }

  if (text === menuLabel(msg.chat.id, 'help')) {
    await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'help'), {
      reply_markup: mainMenuKeyboard(msg.chat.id)
    });
    return;
  }

  if (text === menuLabel(msg.chat.id, 'about')) {
    await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'about'), {
      reply_markup: mainMenuKeyboard(msg.chat.id)
    });
    return;
  }

  if (text === menuLabel(msg.chat.id, 'language')) {
    await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'chooseLanguage'), {
      reply_markup: languageKeyboard()
    });
    return;
  }

  if (text === menuLabel(msg.chat.id, 'admin')) {
    await sendAdminPanel(msg.chat.id);
    return;
  }

  if (!isSupportedUrl(text)) {
    await bot.sendMessage(msg.chat.id, t(msg.chat.id, 'invalidLink'), {
      reply_markup: mainMenuKeyboard(msg.chat.id)
    });
    return;
  }

  rememberUrl(msg.chat.id, text);
  enqueueTask(msg.chat.id, () => handleVideo(msg.chat.id, text)).catch(() => {});
});

bot.on('polling_error', (error) => {
  console.error('POLLING ERROR:', error.message);
  if (OWNER_CHAT_ID) {
    bot.sendMessage(OWNER_CHAT_ID, `Polling error: ${error.message}`).catch(() => {});
  }
});

bot.setMyCommands([
  { command: 'start', description: 'Open main menu' },
  { command: 'help', description: 'Show help' },
  { command: 'music', description: 'Find music in video' },
  { command: 'cancel', description: 'Cancel current admin action' }
]).catch((error) => {
  console.error('SET COMMANDS ERROR:', error.message);
});

bot.setChatMenuButton({ type: 'commands' }).catch((error) => {
  console.error('SET MENU BUTTON ERROR:', error.message);
});
