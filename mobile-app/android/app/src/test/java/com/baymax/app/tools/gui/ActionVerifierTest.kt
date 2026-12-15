package com.baymax.app.tools.gui

import com.baymax.app.tools.impl.gui.ActionVerifier
import com.baymax.app.tools.impl.gui.UiHierarchyParser
import org.junit.Assert.*
import org.junit.Test

class ActionVerifierTest {

    private fun makeElement(
        text: String = "",
        packageName: String = "com.test.app",
        contentDesc: String = "",
        clickable: Boolean = true
    ) = UiHierarchyParser.UiElement(
        index = 0, className = "android.widget.Button",
        text = text, resourceId = "", contentDesc = contentDesc,
        packageName = packageName,
        bounds = intArrayOf(0, 0, 100, 100), centerX = 50, centerY = 50,
        clickable = clickable, longClickable = false, scrollable = false,
        focusable = true, checkable = false, checked = false,
        enabled = true, selected = false, depth = 0
    )

    @Test
    fun `safe element passes check`() {
        val el = makeElement(text = "Submit")
        val result = ActionVerifier.checkTapSafety(el)
        assertTrue(result.safe)
    }

    @Test
    fun `financial app is blocked`() {
        val el = makeElement(text = "Transfer", packageName = "com.chase.sig.android")
        val result = ActionVerifier.checkTapSafety(el, blockFinancialApps = true)
        assertFalse(result.safe)
        assertTrue(result.reason!!.contains("Financial app"))
    }

    @Test
    fun `financial app allowed when disabled`() {
        val el = makeElement(text = "Transfer", packageName = "com.chase.sig.android")
        val result = ActionVerifier.checkTapSafety(el, blockFinancialApps = false)
        assertTrue(result.safe)
    }

    @Test
    fun `payment button is blocked`() {
        val el = makeElement(text = "Place Order")
        val result = ActionVerifier.checkTapSafety(el)
        assertFalse(result.safe)
        assertTrue(result.reason!!.contains("Payment"))
    }

    @Test
    fun `destructive action is blocked`() {
        val el = makeElement(text = "Factory Reset")
        val result = ActionVerifier.checkTapSafety(el)
        assertFalse(result.safe)
        assertTrue(result.reason!!.contains("Destructive"))
    }

    @Test
    fun `isFinancialApp detects known packages`() {
        assertTrue(ActionVerifier.isFinancialApp("com.chase.sig.android"))
        assertTrue(ActionVerifier.isFinancialApp("com.paypal.android.p2pmobile"))
        assertFalse(ActionVerifier.isFinancialApp("com.twitter.android"))
    }
}
