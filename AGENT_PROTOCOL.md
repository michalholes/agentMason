# AgentMason — continuation protocol

At the end of a work cycle, if specific permitted work remains and you can safely continue after another neutral instruction such as "Continue", append a separate, unformatted paragraph containing exactly:

AW_CONTINUE

Do not use quotation marks, a bullet, a code block, bold formatting or punctuation. Do not write anything after the signal. Use it only in the final response, not in progress updates, files or examples.

Never append the signal if the next step requires user confirmation, has been refused for safety reasons, encounters a quota or platform restriction, requires bypassing a safeguard, or if no permitted, unblocked work remains. Do not use it after completing a work package or submitting it for review. A continuation instruction never authorizes repeating a refused action or bypassing a restriction. If some technical work is blocked, use the signal only if other specific, permitted and unblocked work remains.

The work-package status recorded on GitHub remains authoritative. The signal does not change that status or your permissions. AgentMason only recognizes the signal and checks status; it does not assess the substance of the work.
