// Set Telegram config directly via HTTP call to write to SecurePrefs
// This bypasses the UI input issues with secureTextEntry fields

const botToken = BOT_TOKEN;
const chatId = CHAT_ID;

const config = JSON.stringify({
    telegramEnabled: true,
    telegramBotToken: botToken,
    telegramChatId: chatId,
    discordEnabled: false,
    discordBotToken: "",
    slackEnabled: false,
    slackBotToken: "",
    whatsappEnabled: false,
    whatsappAccessToken: "",
    composioEnabled: false,
    composioApiKey: "",
    googleEnabled: false,
    googleAccessToken: "",
    googleRefreshToken: "",
    googleScopes: "gmail.readonly,calendar.readonly,drive.readonly"
});

output.config = config;
output.result = "prepared";
