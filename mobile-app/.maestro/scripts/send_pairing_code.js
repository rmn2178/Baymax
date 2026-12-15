// Send the pairing code to the Telegram bot (simulates user sending it in chat)
// Maestro passes env: BOT_TOKEN, CHAT_ID, PAIRING_CODE

const botToken = BOT_TOKEN;
const chatId = CHAT_ID;
const code = PAIRING_CODE;

if (!code || code === "------" || code.length < 6) {
    console.log("WARNING: Pairing code not available: " + code);
    output.pairingResult = "no_code";
} else {
    // Send the pairing code as a message from the user to the bot
    // This simulates the user typing the code in Telegram
    // Note: We can't send AS the user via Bot API, but the bot's getUpdates 
    // will see messages from the user. Since we can't impersonate the user,
    // we need a different approach.
    //
    // The actual flow is: user sends code in Telegram → bot polls getUpdates → sees code
    // For E2E test, we need the actual Telegram user to send the code.
    // We'll use the bot's sendMessage to echo the code, which won't work for pairing.
    //
    // Alternative: Call the DevicePairing.tryPair() directly via the app.
    // We'll output the code so the shell script can handle pairing via ADB.
    
    console.log("Pairing code extracted: " + code);
    output.pairingCode = code;
    output.pairingResult = "code_extracted";
}
