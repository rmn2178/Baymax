package com.baymax.app.tools

/**
 * User-configurable behavior override applied to a whole [ToolRiskLevel]
 * bucket. Wire format is the enum name as-is (e.g. "ALWAYS_ASK") — keep
 * names stable, migrations required if renamed.
 */
enum class ToolSafetyMode {
    /** Skip approval entirely for this risk level. */
    ALWAYS_ALLOW,

    /** Approve on first use per session, then auto-allow for rest of session. */
    ASK_ONCE_PER_SESSION,

    /** Prompt on every execution; session grants are ignored. */
    ALWAYS_ASK,

    /** Hard deny. [ToolEngine] returns Error(code="DENIED_BY_POLICY"). */
    ALWAYS_DENY;

    companion object {
        fun fromStringOrNull(s: String?): ToolSafetyMode? =
            values().firstOrNull { it.name == s }
    }
}
