package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.ScreenshotPrivacyFilter
import org.junit.Assert.*
import org.junit.Test

class ScreenshotPrivacyFilterTest {

    @Test
    fun `detects financial apps`() {
        assertTrue(ScreenshotPrivacyFilter.isSensitiveApp("com.chase.sig.android"))
        assertTrue(ScreenshotPrivacyFilter.isSensitiveApp("com.paypal.android.p2pmobile"))
        assertFalse(ScreenshotPrivacyFilter.isSensitiveApp("com.twitter.android"))
    }

    @Test
    fun `detects messaging apps`() {
        assertTrue(ScreenshotPrivacyFilter.isMessagingApp("com.whatsapp"))
        assertTrue(ScreenshotPrivacyFilter.isMessagingApp("org.telegram.messenger"))
        assertFalse(ScreenshotPrivacyFilter.isMessagingApp("com.google.android.gm"))
    }
}
