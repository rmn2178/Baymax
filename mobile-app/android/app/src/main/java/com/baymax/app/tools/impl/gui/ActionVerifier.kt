package com.baymax.app.tools.impl.gui

/**
 * Pre-execution safety checks and post-execution verification for GUI agent actions.
 */
object ActionVerifier {

    private val financialPackages = setOf(
        "com.chase.sig.android",
        "com.bankofamerica.cashpromobile",
        "com.wf.wellsfargomobile",
        "com.paypal.android.p2pmobile",
        "com.venmo",
        "com.squareup.cash",
        "com.google.android.apps.walletnfcrel",
        "com.robinhood.android",
        "com.coinbase.android",
        "com.binance.dev",
    )

    private val paymentPatterns = listOf(
        Regex("""place\s*order""", RegexOption.IGNORE_CASE),
        Regex("""confirm\s*payment""", RegexOption.IGNORE_CASE),
        Regex("""send\s*money""", RegexOption.IGNORE_CASE),
        Regex("""pay\s*now""", RegexOption.IGNORE_CASE),
        Regex("""buy\s*now""", RegexOption.IGNORE_CASE),
        Regex("""purchase""", RegexOption.IGNORE_CASE),
        Regex("""complete\s*transaction""", RegexOption.IGNORE_CASE),
        Regex("""transfer\s*funds""", RegexOption.IGNORE_CASE),
    )

    private val destructivePatterns = listOf(
        Regex("""delete\s*all""", RegexOption.IGNORE_CASE),
        Regex("""factory\s*reset""", RegexOption.IGNORE_CASE),
        Regex("""erase\s*(everything|all|device)""", RegexOption.IGNORE_CASE),
        Regex("""format\s*(device|storage)""", RegexOption.IGNORE_CASE),
        Regex("""wipe\s*(data|device)""", RegexOption.IGNORE_CASE),
    )

    data class SafetyResult(
        val safe: Boolean,
        val reason: String? = null
    )

    /**
     * Check if tapping the given element is safe.
     */
    fun checkTapSafety(
        element: UiHierarchyParser.UiElement,
        blockFinancialApps: Boolean = true
    ): SafetyResult {
        // Block financial app interactions
        if (blockFinancialApps && element.packageName in financialPackages) {
            return SafetyResult(false, "Financial app detected (${element.packageName}). " +
                "GUI agent is blocked from interacting with financial apps for safety.")
        }

        val text = element.text
        val desc = element.contentDesc

        // Check payment patterns
        for (pattern in paymentPatterns) {
            if (pattern.containsMatchIn(text) || pattern.containsMatchIn(desc)) {
                return SafetyResult(false, "Payment/purchase action detected: \"${text.take(50)}\". " +
                    "Stopping for user confirmation.")
            }
        }

        // Check destructive patterns
        for (pattern in destructivePatterns) {
            if (pattern.containsMatchIn(text) || pattern.containsMatchIn(desc)) {
                return SafetyResult(false, "Destructive action detected: \"${text.take(50)}\". " +
                    "Stopping for user confirmation.")
            }
        }

        return SafetyResult(true)
    }

    /**
     * Check if a package is a financial app.
     */
    fun isFinancialApp(packageName: String): Boolean = packageName in financialPackages
}
