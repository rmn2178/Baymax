package com.baymax.app.tools.impl.gui

import android.graphics.*

/**
 * Mask sensitive data in screenshots before sending to cloud VLMs.
 * Detects password fields, credit card patterns, SSNs, and bank balances
 * in the UI hierarchy and blurs/masks those regions in the bitmap.
 */
object ScreenshotPrivacyFilter {

    private val sensitivePatterns = listOf(
        Regex("""\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b"""),  // credit card
        Regex("""\b\d{3}-\d{2}-\d{4}\b"""),                        // SSN
        Regex("""\$[\d,]+\.\d{2}\b"""),                              // money amounts
        Regex("""\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b""", RegexOption.IGNORE_CASE), // email
    )

    private val sensitivePackages = setOf(
        "com.chase.sig.android",           // Chase Bank
        "com.bankofamerica.cashpromobile",  // BoA
        "com.wf.wellsfargomobile",          // Wells Fargo
        "com.paypal.android.p2pmobile",     // PayPal
        "com.venmo",                        // Venmo
        "com.squareup.cash",               // Cash App
        "com.google.android.apps.walletnfcrel", // Google Pay
    )

    private val messagingPackages = setOf(
        "com.whatsapp",
        "org.telegram.messenger",
        "com.facebook.orca",
        "com.google.android.apps.messaging",
        "com.discord",
    )

    private val maskPaint = Paint().apply {
        color = Color.DKGRAY
        style = Paint.Style.FILL
    }

    fun isSensitiveApp(packageName: String): Boolean {
        return packageName in sensitivePackages
    }

    fun isMessagingApp(packageName: String): Boolean {
        return packageName in messagingPackages
    }

    /**
     * Anonymize a screenshot by masking sensitive UI elements.
     * Returns a new bitmap with sensitive areas masked.
     */
    fun anonymize(
        screenshot: Bitmap,
        elements: List<UiHierarchyParser.UiElement>,
        blurMessages: Boolean = false
    ): Bitmap {
        val mutable = screenshot.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(mutable)

        for (element in elements) {
            var shouldMask = false

            // Mask password fields
            if (element.className.contains("EditText", ignoreCase = true)) {
                // Check for password input type via resource ID hints
                if (element.resourceId.contains("password", ignoreCase = true) ||
                    element.resourceId.contains("pin", ignoreCase = true) ||
                    element.contentDesc.contains("password", ignoreCase = true)) {
                    shouldMask = true
                }
            }

            // Mask fields matching sensitive patterns
            if (element.text.isNotEmpty()) {
                for (pattern in sensitivePatterns) {
                    if (pattern.containsMatchIn(element.text)) {
                        shouldMask = true
                        break
                    }
                }
            }

            // Mask message bubbles in messaging apps
            if (blurMessages && isMessagingApp(element.packageName)) {
                if (element.className.contains("TextView") &&
                    element.text.length > 10) {
                    shouldMask = true
                }
            }

            if (shouldMask) {
                val rect = RectF(
                    element.bounds[0].toFloat(), element.bounds[1].toFloat(),
                    element.bounds[2].toFloat(), element.bounds[3].toFloat()
                )
                canvas.drawRect(rect, maskPaint)
            }
        }

        return mutable
    }
}
