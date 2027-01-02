#!/usr/bin/env bash
# Run every clock test before shipping ANY clock/time-tracking change.
set -e
cd "$(dirname "$0")/.."
echo "── reconstruction unit suite ──";      node test_clock_restore.js
echo "── full-day lifecycle (refresh@each) ──"; node clock_lifecycle_e2e.js
echo "── live-handler harness (real handlers + fake DB + round-trip) ──"; node tests/clock_handlers.test.js
echo "── jobs->WO integration (approval=1 WO/0 jobs, project link, repair) ──"; node tests/approval_integration.test.js
echo "── live dashboard status (latest-event wins over stale session cache) ──"; node tests/dash_live_status.test.js
echo "── WO field permissions (tech reads but can't change description/resolution) ──"; node tests/wo_perms.test.js
echo "── sync last-writer-wins merge (offline edits survive; no clobber of untouched) ──"; node tests/lww_merge.test.js
echo "── post-sync redraw (new rows show without a full reload; modal-safe) ──"; node tests/rerender_after_sync.test.js
echo "── changed-only push r32 (untouched records skipped; edits/new always push) ──"; node tests/changed_push_r32.test.js
echo "── sync convergence net (2 clients: stale session never clobbers; edits+offline survive) ──"; node tests/sync_convergence.test.js
echo "── quote extras round-trip (equipment/per-diem/svc/discount-type/exec/dates survive sync) ──"; node tests/quote_extras_roundtrip.test.js
echo "── quote lifecycle 2-device (create/edit/delete/offline converge; no clobber; no resurrect) ──"; node tests/quote_lifecycle.test.js
echo "── version gate (stale build is blocked from writing shared data; only strictly-newer blocks) ──"; node tests/version_gate.test.js
echo "── version-gate chokepoint (ALL writes app-wide suppressed on stale build; reads always pass) ──"; node tests/version_gate_chokepoint.test.js
echo "── WO lifecycle 2-device (offline edit survives pull; stale tab no-clobber; reload gate; hash trap) ──"; node tests/wo_lifecycle.test.js
echo "── invoice lifecycle 2-device (offline edit survives; cross-device no-revert; stale no-clobber; reload gate) ──"; node tests/invoice_lifecycle.test.js
echo "── field-tech WO visibility (techs load their assigned work orders; office pull stays gated) ──"; node tests/tech_wo_load.test.js
echo "── WO expense preserve (a just-added expense is not dropped by the full-replace pull) ──"; node tests/wo_expense_preserve.test.js
echo "── WO children + payments preserve (just-added parts/labor/checklist/payments not dropped by full-replace pull) ──"; node tests/wo_children_preserve.test.js
echo "── post-sync redraw covers WO + field + dash (new tag/status appears without a manual reload) ──"; node tests/rerender_pages.test.js
echo "── clock-is-timesheet Phase 1 (clock-in opens the day line; excluded from payroll; zero movement; edit-safe) ──"; node tests/clock_timesheet_line.test.js
echo "── clock paid-hours math (base/office paid; lunch subtracted; break not double-counted; Lisa 7h28m) ──"; node tests/clock_paid_hours.test.js
echo "── clock-punch visibility (My Hours + office show the day's in/out/break/lunch punches) ──"; node tests/punch_timeline.test.js
echo "── work notes (tech owns own-day note; office edits any; every change audited; r48 no auto-lock) ──"; node tests/work_note.test.js
echo "── day lock (soft lock=time.correct; processed=sealed; reopen needs payroll.unlock; all audited) ──"; node tests/day_lock.test.js
echo "── clock day split (overnight splits at midnight; forgot-clock-out capped at 24h+flagged; sums exact) ──"; node tests/clock_day_split.test.js
echo "── WO status workflow (field=mobile statuses; closed=locked; auto NEW→In-Progress only from NEW) ──"; node tests/wo_status_workflow.test.js
echo "── WS-1 status gate (every ghost literal → a configured id; unknown untouched; setWOStatus audits+pushes) ──"; node tests/wo_status_gate.test.js
echo "── WS-2 env storage isolation (prod keeps tcssv8; staging gets its own store; prod key always wins) ──"; node tests/env_storage_isolation.test.js
echo "── WS-3a child changed-only (pulled===local hash; unchanged skip; edit pushes; payroll too) ──"; node tests/wo_children_changedpush.test.js
echo "── WS-3b WO-child windowing (pulls bounded; on-demand loader seeds snapshot; no re-push churn) ──"; node tests/wo_child_windowing.test.js
echo "── #6 field job label (tech clock list + pickers lead with WO# · description; no bare numbers, no dup) ──"; node tests/field_job_label.test.js
echo "── #5 tech dashboard hand-off hide (a handed-off WO drops off Today's Schedule like it drops off the WO list; owner-toggle respected) ──"; node tests/dash_handoff_hide.test.js
echo "── #4 WO tech filter gate (field logins never offer office-only statuses — chips + dropdown; owner unaffected) ──"; node tests/wo_tech_filter_gate.test.js
echo "── #3 dispatch reschedule-follow (a job rescheduled to another day no longer vanishes; board follows it; drag-state reset) ──"; node tests/dispatch_reschedule_follow.test.js
echo "── #2 clock destination picker (office↔WO two-way; per-destination segments on the workDay; itemized per-leg rows; payroll-excluded; mid-office restore) ──"; node tests/clock_destination_picker.test.js
echo "── ★ HARDENING PROOF SUITE: red-then-green reproductions of every hardened failure (clobber/leak/payroll/status/windowing/segments) ──"; node tests/hardening_proof.test.js
echo "── ★ PILOT SMOKE: office↔field WO lifecycle end-to-end (create→assign→tech-sees→clock-in auto-status→field→office pricing/invoicing→closed locks+drops; two-device convergence at every hand-off) ──"; node tests/wo_lifecycle_smoke.test.js
echo "── r85 deploy-smoothness (SW install precache parses+caches the app JS, crash-proof; boot splash wired, no white flash) ──"; node tests/sw_precache_boot.test.js
echo "── r86 approval-token persistence (portal link always resolves; Q-2071 404 red-then-green; stable/idempotent; offline-safe) ──"; node tests/approval_token_persist.test.js
echo "── Phase 1 portal e-signature (quote-first write; token-gated signature record w/ PNG+consent+total-at-time; expiry blocks; change-request audited) ──"; node tests/portal_signature.test.js
echo "── r87 proposal approval link (click-tracking off so the Approve link isn't rewritten through a dead tracking domain) ──"; node tests/proposal_email_link.test.js
echo "── r88 office signed-approval view (Quote Details shows the customer's signature + audit; scoped to the quote; empty-safe; typed vs drawn) ──"; node tests/office_signed_view.test.js
echo "── r89 durable notifications (fragile local approval bell retired; approvals now post to the cross-device wt_notifications feed via DB trigger) ──"; node tests/durable_notifications.test.js
echo "── r91 Needs Action queue (signed-but-unconverted + change requests surface on the office dashboard; drops off once a WO exists) ──"; node tests/needs_action_queue.test.js
echo "── r92 claim round-trip (Needs Action 'Claim' rides quote_extras; survives sync; unclaimed stays null) ──"; node tests/claim_roundtrip.test.js
echo "── r93 escalation settings (owner-configurable; fail-safe/opt-out on·24h·48h; keys ride settings_json the pg_cron job reads) ──"; node tests/escalation_settings.test.js
echo "── r94 WO status-save + chips (Dawn: detail dropdown auto-saves like the list badge; quote-in-id chip filters; hand-off hidden from tech chips but still settable) ──"; node tests/wo_status_save_and_chips.test.js
echo "── r95 legacy proposal-terms cleanup (old qq-tc/s-tc/assumptions/exclusions/T&C-by-job-type editors removed; builder intact; stored tc not blanked) ──"; node tests/terms_cleanup.test.js
echo "── r96 Proposal Terms drag-reorder (▲▼ → click-drag handle, mouse+touch; same-card constrained; dead 'edit wording' link/hint removed, Exec Summary link kept) ──"; node tests/qt_drag_reorder.test.js
echo "── r97 quote-list action buttons (tiny icon squares → readable labeled buttons; same handlers; row wraps) ──"; node tests/quote_list_actions.test.js
echo "── r100 PO-list action layout (removed reserved blank Receive slot; buttons group + left-align) ──"; node tests/po_list_actions.test.js
echo "── r102 quote send reliable Sent-flip (canonical id for email tag + status flip; blank-id send no longer stuck on Draft) ──"; node tests/quote_send_status_flip.test.js
echo "── r312 proposal PDF filename follows the quote brand (TCSS/DCC short name) ──"; node tests/proposal_filename_brand.test.js
echo "── r313 unique DOM ids (eq-to collision) + preview Email targets the shown quote ──"; node tests/unique_dom_ids_and_email_target.test.js
echo "── r314 billable labor rounding + WO invoice bill-to/cents + status-pick not dirty ──"; node tests/labor_rounding_billto_wodirty.test.js
echo "── r316 every bell / email deep link opens the ITEM (all engine modules + slip/tool/expense/contact) ──"; node tests/bell_deeplinks_all_modules_r316.test.js
echo "── r317 outside-window WOs: no resurrection of server-deleted WOs, no stale clobber (cloud check by id) ──"; node tests/wo_outside_window_no_resurrect_r317.test.js
echo "── r318 invoice email opens Review & Send (From/To/CC/Subject + live preview); send uses the previewed HTML — no blind invoice email ──"; node tests/invoice_review_send_r318.test.js
echo "── r319 TCSS↔DCC switch on an invoice or work order re-prices STANDARD labor (custom rates kept), like quotes ──"; node tests/brand_switch_labor_reprice_r319.test.js
echo "── r320 rich-text: follow-along toolbar, shortcuts, Word-style brush, point sizes ──"; node tests/rte_follow_shortcuts_brush_pt_r320.test.js
echo "── r321 shared toolbar: Highlight, Line, Word-style Brush on every rich editor ──"; node tests/rte_shared_brush_hilite_line_r321.test.js
echo "── r322 payroll: weekly OT, duplicate shifts vs real multi-shift days, settings holidays + before/after rule, local dates ──"; node tests/payroll_engine_r322.test.js
echo "── r323 time off spread over workdays, paid up to the balance, rest unpaid; leave policy + starting balances in settings ──"; node tests/leave_spread_r323.test.js
echo "── r324 live-test fixes: clock Today counts every shift, in-app dialogs, approved leave needs no lock ──"; node tests/payroll_live_fixes_r324.test.js
echo "── r327 live-test fixes: every shift on a day shows and locks, reopen needs a reason, changed-after-processing warning, banner names who is blocked ──"; node tests/payroll_live_fixes_r327.test.js
echo "── r328 live-test fixes: manual entries never overwrite a clocked/leave day, All Timesheets keeps its filter, time correction dialog works and is guarded ──"; node tests/payroll_live_fixes_r328.test.js
echo "── r329 live-test fixes: blank time-off hours = full days, request name must be on the team, manual-entry days sync immediately ──"; node tests/payroll_live_fixes_r329.test.js
echo "── r330 leave roll over toggles (default off = forfeit Dec 31) ──"; node tests/leave_rollover_r330.test.js
echo "── r331 live-test fixes: year-end notice on every start-up, approval dialog shows unpaid hours ──"; node tests/payroll_live_fixes_r331.test.js
echo "── r332 leave accrual / bank / advance / cancel approved ──"; node tests/leave_accrual_bank_r332.test.js
echo "── r333 time-off sync: changed-only push, no stale clobber ──"; node tests/timeoff_sync_clobber_r333.test.js
echo "── r334 prod/staging chosen per tab ──"; node tests/env_per_tab_r334.test.js
echo "── r335 Clock Teammate: payroll, overnight, lock, live panel ──"; node tests/team_clock_r335.test.js
echo "── r337 processed under another pay-period setting ──"; node tests/processed_overlap_r337.test.js
echo "── r339 quote job site address + approval-page proposal copy ──"; node tests/quote_site_and_portal_view_r339.test.js
echo "── r340 clock-out push, runaway readout, crew clock, dashboard perms ──"; node tests/clockout_push_runaway_r340.test.js
echo "── r341 saved job sites per customer ──"; node tests/customer_sites_r341.test.js
echo "── r342 calendar dates local ──"; TZ=America/New_York node tests/caldate_local_r342.test.js
echo "── r343 WO lock reset ──"; node tests/wo_lock_reset_r343.test.js
echo "── r343 WO time / invoice ──"; node tests/wo_time_invoice_r343.test.js
echo "── r343 page load timeout ──"; node tests/sw_nav_timeout_r343.test.js
echo "── r344 invoice due/notes/email logo ──"; TZ=America/New_York node tests/invoice_email_due_notes_r344.test.js
echo "── r345 offline libraries ──"; node tests/sw_offline_libs_r345.test.js
echo "── r347 changed-only push ──"; node tests/sync_changed_only_rows_r347.test.js
echo "── r348 failed writes retried ──"; node tests/push_retry_unsent_r348.test.js
echo "── r349 delete of gone row stops retrying ──"; node tests/delete_tombstone_done_r349.test.js
echo "── r355 no resurrection of cloud-missing rows ──"; node tests/no_resurrection_cloud_missing_r355.test.js
echo "── r372 customers/contacts no resurrection ──"; node tests/customers_contacts_no_resurrect_r372.test.js
echo "── r373 owning company stamped on create ──"; node tests/owner_company_stamp_r373.test.js
echo "── r374 PO linked to a picked work order ──"; node tests/po_link_picked_wo_r374.test.js
echo "── r376 companies per person, own-only, reassign ──"; node tests/access_scope_reassign_r376.test.js
echo "── r380 leads permissions (matrix = database) + Settings → Leads ──"; node tests/leads_settings_r380.test.js
echo "── r381 Leads page: board, list, form, timeline, assign, delete, menu follows the module ──"; node tests/leads_page_r381.test.js
echo "── r382 lead reminders (one engine), bell opens the lead, Recycle Bin, picker by company ──"; node tests/lead_reminders_r382.test.js
echo "── r356 no cross-environment quote takeover ──"; node tests/cross_env_quote_takeover_r356.test.js
echo "── r357 changed-only app_collections + margin_floors ──"; node tests/changed_only_collections_floors_r357.test.js
echo "── r358 email lookup + send-time typo check ──"; node tests/email_lookup_typo_check_r358.test.js
echo "── r359 deleted customers/contacts/team never load ──"; node tests/deleted_rows_never_load_r359.test.js
echo "── r360 email identity from Settings only (no hard-coded company domain/mailbox) ──"; node tests/email_identity_from_settings_r360.test.js
echo "── r361 tools Check Out reachable on a phone ──"; node tests/tools_phone_checkout_r361.test.js
echo "── r383 tool loans: only the people in a loan can move it ──"; node tests/tool_loan_participants_r383.test.js
echo "── r384 lead → quote / work order / customer ──"; node tests/lead_conversion_r384.test.js
echo "── r386 lead reports ──"; node tests/lead_reports_r386.test.js
echo "── r388 need for a teammate + bottom bar from favorites ──"; node tests/need_teammate_mobile_favs_r388.test.js
echo "── r390 lead duplicates ──"; node tests/lead_duplicates_r390.test.js
echo "── r391 website form → leads ──"; node tests/lead_website_form_r391.test.js
echo "── r392 need ↔ offer link + date picker ──"; node tests/tool_need_offer_link_r392.test.js
echo "── r394 tool need right now ──"; node tests/tool_need_right_now_r394.test.js
echo "── r397 work order opens on the first minute ──"; node tests/wo_first_minute_auto_open_r397.test.js
echo "── r362 one full sync at a time (prod tab freeze) ──"; node tests/sync_single_flight_r362.test.js
echo "── r363 never compress a big DB on the page ──"; node tests/pack_never_blocks_main_r363.test.js
echo "── r364 retired junk jobs leave the local cache ──"; node tests/retire_junk_jobs_r364.test.js
echo "── r365 older expenses are not kept forever ──"; node tests/expenses_window_trim_r365.test.js
echo "── r366 a closed work order takes no child changes ──"; node tests/closed_wo_child_writes_r366.test.js
echo "── r367 no native dialogs on the work order screen ──"; node tests/wo_no_native_dialogs_r367.test.js
echo "── r368 no native dialogs in Quotes ──"; node tests/quotes_no_native_dialogs_r368.test.js
echo "── r369 no native dialogs in Work Tracking ──"; node tests/worktracking_no_native_dialogs_r369.test.js
echo "── r370 no native dialogs anywhere + non-uuid tombstones dropped ──"; node tests/no_native_dialogs_app_wide_r370.test.js
echo "── r371 snapshots per environment, no decompress to read a date ──"; node tests/snapshot_env_keys_no_unpack_r371.test.js
echo "── r103 editor id-retention (durable active-quote id survives a QQ re-render → no dup-on-save; emailQuoteQQ saves+numbers first, no 'DRAFT' stub) ──"; node tests/quote_editor_id_retention.test.js
echo "── r104 material+labor itemization (per-quote split/summary presentation + hours toggle; totals unchanged; legacy → combined; syncs via quote_extras) + r105 lump-sum/style mutual exclusion ──"; node tests/quote_itemization_style.test.js
echo "── r106 tax 2-decimal (quarter-point 6.00/6.25/6.50/6.75 via pctTax; margin pct unchanged) + fixed Save/Total action bar + r107 discount $/% labels ──"; node tests/quote_tax_and_footer.test.js
echo "── r108 equipment delivery/pickup charge (folds into equipment cost → quote total) + equipment shown on the client proposal (rental + delivery lines) ──"; node tests/quote_equipment_delivery.test.js
echo "── r109 equipment summary-line toggle (per-quote: break equipment onto its own Pricing Summary line vs fold into Equipment & Materials; rows always re-sum to the same subtotal) ──"; node tests/quote_equip_sepline.test.js
echo "── r110 collapsible quote sections (every editor section but Line Items + Pricing folds; new/dup open expanded; per-quote memory syncs; Proposal Terms unified) ──"; node tests/quote_section_collapse.test.js
echo "── r398 techs give us leads + referral bonuses ──"; node tests/tech_leads_r398.test.js
echo "── r399 one Save Settings + tech referrals switch ──"; node tests/leads_one_save_tech_switch_r399.test.js
echo "── r401 one Save Settings for every tab ──"; node tests/one_save_settings_r401.test.js
echo "── r403 open-tab changes + proposal subject ──"; node tests/settings_open_tab_subject_r403.test.js
echo "── r404 Ctrl+S saves the window in front ──"; node tests/ctrl_s_save_shortcut_r404.test.js
echo "── r404 proposal email message ──"; node tests/proposal_email_message_r404.test.js
echo "── r406 Invoice Editor plain Save ──"; node tests/invoice_plain_save_r406.test.js
echo "── r407 invoice save keeps its fields and status ──"; node tests/invoice_save_keeps_fields_status_r407.test.js
echo "── r408 a save during a sync still reaches the cloud ──"; node tests/save_during_sync_r408.test.js
echo "── r409 step 5 client: refresh by permission, saved copy per person ──"; node tests/step5_client_cache_owner_r409.test.js
echo "── r410 quotes follow the matrix; letterhead carries quote → WO → invoice ──"; node tests/quotes_matrix_letterhead_r410.test.js
echo "── r411 made by the signed-in person; the bill belongs to whoever sends it ──"; node tests/signed_in_person_invoice_company_r411.test.js
echo "── r412 clock a teammate; a technician sees their own time ──"; node tests/clock_teammate_own_records_r412.test.js
echo "── r413 double clock warnings ──"; node tests/double_clock_warning_r413.test.js
echo "── r414 own clock at base counts (Start Day, no session yet) ──"; node tests/own_clock_at_base_r414.test.js
echo "── r415 permission keys + answer key ──"; node tests/perm_keys_r415.test.js
echo "── r416 work orders enforced ──"; node tests/perm_wo_r416.test.js
echo "── r418 invoices enforced ──"; node tests/perm_inv_r418.test.js
echo "── r419 POs + vendors enforced ──"; node tests/perm_po_r419.test.js
echo "── r420 late download keeps local write ──"; node tests/late_download_keeps_local_write_r420.test.js
echo "── r421 contracts + managed services enforced ──"; node tests/perm_ctr_ms_r421.test.js
echo "── r422 inventory + price catalog enforced ──"; node tests/perm_inv_r422.test.js
echo "── r423 Team edit keeps the real role ──"; node tests/team_edit_keeps_role_r423.test.js
echo "── r424 time enforced in the database ──"; node tests/perm_time_r424.test.js
echo "── r425 shared log table enforced ──"; node tests/perm_collections_r425.test.js
echo "── r426 absence alert through the one engine ──"; node tests/absence_alert_engine_r426.test.js
echo "── r427 Word scope paste keeps tables + numbering ──"; node tests/scope_paste_word_table_r427.test.js
echo "── r429 scope box: cleared really means cleared ──"; node tests/scope_clear_leftovers_r429.test.js
echo "── r430 customer Bill To + newest account sort ──"; node tests/customer_bill_to_r430.test.js
echo "── r431 WO status pill opens, alert emails own sender ──"; node tests/wo_status_tap_and_alert_from_r431.test.js
echo "── r432 status history in the database + audit log office-only ──"; node tests/wo_status_history_r432.test.js
echo "── r433 device keeps only what its person may see / send ──"; node tests/device_keeps_only_allowed_r433.test.js
echo "── r434 job + time leftovers dropped ──"; node tests/device_drops_job_and_time_leftovers_r434.test.js
echo "── r435 customers / contacts / quotes read ──"; node tests/cust_contacts_quotes_read_r435.test.js
echo "── r436 work-order Bill To ──"; node tests/wo_bill_to_r436.test.js
echo "── r437 sign-out this device only ──"; node tests/signout_this_device_only_r437.test.js
echo "── r439 Test Eric run fixes ──"; node tests/eric_run_fixes_r439.test.js
echo "── r440 work order uses the one time clock ──"; node tests/wo_clock_one_clock_r440.test.js
echo "✅ all tests passed"
echo "── r441 chocolate on-site clock ──"; node tests/chocolate_onsite_r441.test.js
echo "── r443 statuses built in / field log first ──"; node tests/statuses_builtin_fieldlog_r443.test.js
echo "── r445 closed WO looks closed ──"; node tests/closed_wo_looks_closed_r445.test.js
echo "── r447 WO notes log ──"; node tests/wo_notes_log_r447.test.js
echo "── r448 proposal page breaks + check before sending ──"; node tests/proposal_pagebreaks_presend_r448.test.js
echo "── r450 invoice PDF pages + agreement clause ──"; node tests/invoice_pdf_pages_terms_company_r450.test.js
echo "── r453 clock safeguards ──"; node tests/clock_safeguards_r453.test.js
echo "── r454 Eric-run fixes ──"; node tests/eric_run_fixes_r454.test.js
echo "── r455 tall sections may split ──"; node tests/tall_section_splits_r455.test.js
echo "── r456 comment lines ──"; node tests/comment_lines_r456.test.js
echo "── r460 comment lines one way ──"; node tests/comment_line_one_way_r460.test.js
echo "── r458 comment line focus + Enter ──"; node tests/comment_line_focus_enter_r458.test.js
echo "── r461 proposal Reply-To + BCC ──"; node tests/proposal_reply_rep_bcc_r461.test.js
echo "── r462 DCC proposals from address ──"; node tests/dcc_quote_from_r462.test.js
echo "── r463 labor rate note ──"; node tests/labor_rate_note_r463.test.js
echo "── r464 quote approval ──"; node tests/quote_approval_r464.test.js
echo "── r465 quote approval fixes ──"; node tests/quote_approval_fixes_r465.test.js
echo "── r466 quote revisions ──"; node tests/quote_revisions_r466.test.js
echo "── r467 approval per company · revisions signed · duplicate ──"; node tests/quote_r467.test.js
echo "── r469 convert gate · out guard · letterhead · waiting on me ──"; node tests/quote_r469.test.js
echo "── r470 gate acts on its quote · card refresh · signed convert ──"; node tests/quote_r470.test.js
echo "── r471 bell cleanup ──"; node tests/notif_bell_r471.test.js
echo "── r472 ──"; node tests/notif_r472.test.js
echo "── r473 ──"; node tests/quote_open_r473.test.js
echo "── r474 ──"; node tests/preview_phone_fit_r474.test.js
echo "── r475 ──"; node tests/phone_fit_alert_secret_r475.test.js
echo "── r479 ──"; node tests/proposal_filename_r479.test.js
echo "── r484 ──"; node tests/settings_merge_only_r484.test.js
echo "── r484 expenses ──"; node tests/expenses_parallel_load_r484.test.js
echo "── r485 ──"; node tests/settings_field_paths_r485.test.js
echo "── r486 ──"; node tests/dash_open_wo_tiles_r486.test.js
echo "── r487 ──"; node tests/auth_lock_timeout_r487.test.js
echo "── r488 ──"; node tests/dash_numbers_r488.test.js
echo "── r489 ──"; node tests/fiscal_year_per_company_r489.test.js
echo "── r490 ──"; node tests/story1_fixes_r490.test.js
echo "── r491 ──"; node tests/invoice_from_quote_material_r491.test.js
echo "── r492 ──"; node tests/story1_fixes_r492.test.js
echo "── r493 ──"; node tests/story1_display_r493.test.js
echo "── r494 ──"; node tests/team_pay_private_r494.test.js
echo "── r495 ──"; node tests/team_hire_private_r495.test.js
echo "── r496 ──"; node tests/clock_leave_card_r496.test.js
echo "── r497 ──"; node tests/send_keys_off_devices_r497.test.js
echo "── r498 ──"; node tests/approval_only_before_out_r498.test.js
echo "── r499 needs your attention: time-off duplicates + badge + bells, old not-clocked-in alert retired, one list with pluggable sources ──"; node tests/needs_attention_r499.test.js
echo "── r500 time off: a repeat request is refused (app + database), a sent request shows on the Time Clock at once ──"; node tests/time_off_no_repeat_r500.test.js
echo "── r501 nothing twice: a payment once and never past the total, one per diem trip per night ──"; node tests/no_twice_r501.test.js
echo "── r502 forgotten clock-outs asked, no overlapping time, renumbered records ──"; node tests/finish_clock_numbers_r502.test.js
echo "── r504 a clock request approval is one real step (never half-approved) ──"; node tests/clock_request_approve_r504.test.js
echo "── r505 shared log items: no old copies re-sent after a reload, never-sent items kept ──"; node tests/collections_no_stale_resend_r505.test.js
echo "── r506 Mark as off: PTO / vacation / unpaid / not scheduled from Exceptions; people who don't clock in ──"; node tests/mark_off_r506.test.js
echo "── r507 time off never approved into a processed / locked day ──"; node tests/sealed_day_timeoff_r507.test.js
echo "── r510 lead window redesign + lead sheet ──"; node tests/lead_window_r510.test.js
echo "── r511 lead sheet: PDF libs load + save-first ──"; node tests/lead_sheet_r511.test.js
echo "── r513 weak-signal clock-in ──"; node tests/weak_signal_clock_r513.test.js
echo "── r515 email BCC + invoice send + wording ──"; node tests/email_bcc_invoice_wording_r515.test.js
echo "── r517 one invoice layout ──"; node tests/invoice_one_layout_r517.test.js
echo "── r518 invoice polish + named sync warnings ──"; node tests/invoice_polish_sync_names_r518.test.js
echo "── r521 invoice PDF fixes + materials one line ──"; node tests/invoice_r521_pdf_materials.test.js
echo "── r522 company follows quote/customer → WO → invoice ──"; node tests/company_follows_r522.test.js
echo "── r526 quote approvers need the approve permission; sign-in remembers email ──"; node tests/quote_approvers_r526.test.js
echo "── r527 no idle sign-out on staging; install banner remembers Not now ──"; node tests/staging_idle_pwa_r527.test.js
echo "── r528 Story 2/3 fixes ──"; node tests/story3_fixes_r528.test.js
echo "── r530 one WO saves in order ──"; node tests/wo_push_order_r530.test.js
echo "── r530 bell poll + auto-download on every start; open WO checks for newer copy ──"; node tests/live_timers_r530.test.js
echo "── r532 Story 4 tools: dispute/force alerts, overdue, kit split, permissions ──"; node tests/tools_story4_r532.test.js
echo "── r533 hand-off/return pieces, waiting-for-check-in; r534 invoice back to Arial ──"; node tests/tools_invoice_r533.test.js
echo "── r535 helper tech requests/lunch flags/absences reach the office; Story 5 visibility ──"; node tests/helper_tech_own_collections_r535.test.js
echo "── r535 calendar: approved time off + holidays ──"; node tests/calendar_timeoff_r535.test.js
echo "── r536 a decision made during a download stays; lunch −30 min really deducts ──"; node tests/collections_keep_local_decision_r536.test.js; node tests/lunch_deduct_r536.test.js; node tests/workday_late_download_r536.test.js
echo "── r537 act on the current copy after a confirm ──"; node tests/act_on_current_copy_r537.test.js
echo "── r538 dashboard lists forgotten clock-outs + lunch flags ──"; node tests/dash_forgot_lunch_r538.test.js
echo "── r539 Story 6 fixes ──"; node tests/story6_fixes_r539.test.js
echo "── r541 one invoice file everywhere ──"; node tests/invoice_one_file_r541.test.js
echo "── GPS step 1: job location on the server, Off / Flag / Block, company distance ──"; node tests/gps_step1.test.js
echo "── GPS step 3: server judges each punch, office review, Block → Ask the office ──"; node tests/gps_step3.test.js
echo "── GPS step 4: an approval used once on any device; site-only clock; hotel base point ──"; node tests/gps_step4.test.js
echo "── GPS step 5: cleanup — one distance setting, one save, dead auto clock-in gone ──"; node tests/gps_step5.test.js
echo "── r547: GPS Story 8 fixes ──"; node tests/gps_story8_fixes_r547.test.js
echo "── r548: Story 7 no-signal fixes ──"; node tests/story7_no_signal_r548.test.js
echo "── r549: Timesheets Refresh downloads only timesheet tables ──"; node tests/ts_refresh_scope_r549.test.js
echo "── r550: Refresh during a running download fetches fresh; smoke never waits on a dialog ──"; node tests/ts_refresh_fresh_r550.test.js
echo "── r551: own clock requests pass the old-build block; messages above the update bar ──"; node tests/old_build_own_requests_r551.test.js
echo "── r553: approval page lists the items again ──"; node tests/portal_items_r553.test.js
echo "── r554: jobs located from their address on their own ──"; node tests/auto_locate_jobs_r554.test.js
echo "── r555: automatic lookups use the Census only ──"; node tests/auto_locate_census_only_r555.test.js
echo "── r556: dashboard Clocked In counts the same people on both sides; Urgent badge reads priority ──"; node tests/dash_tiles_r556.test.js
echo "── r557: PDF tables repeat their column titles on each new page ──"; node tests/pdf_repeat_heads_r557.test.js
echo "── r558: a download during a WO push cannot bring back the older copy ──"; node tests/wo_push_race_r558.test.js
echo "── r560: end-of-day reminder skips late/short shifts; pick-a-job bar; Clocked In = techs + office line ──"; node tests/clock_reminders_tile_r560.test.js
echo "── r561: no fake \"saved\" on an out-of-date build ──"; node tests/stale_build_no_fake_save_r561.test.js
echo "── r563: the office pins a job on the map / pastes coordinates ──"; node tests/geo_pick_on_map_r563.test.js
echo "── r564: a Save keeps a hand-set job point ──"; node tests/wo_save_keeps_hand_point_r564.test.js
node tests/geo_google_maps_link_r566.test.js
node tests/geo_known_spot_r569.test.js
node tests/geo_pinned_badge_r570.test.js
node tests/site_pin_range_r571.test.js
node tests/geo_site_check_checkbox_r572.test.js
node tests/unsaved_guard_r573.test.js
node tests/auto_site_from_pin_r574.test.js
node tests/new_wo_fresh_geo_box_r575.test.js
node tests/wo_cards_r576.test.js
node tests/list_rows_r578.test.js || exit 1
node tests/pdf_spacer_no_strip_r587.test.js || exit 1
node tests/movable_windows_r590.test.js || exit 1
node tests/no_quote_resume_r594.test.js || exit 1
node tests/geo_fewer_asks_r596.test.js || exit 1
node tests/clock_wake_resync_r598.test.js || exit 1
node tests/clock_jobcard_short_r601.test.js || exit 1
node tests/clock_undo_travel_office_r603.test.js || exit 1
node tests/start_day_no_location_r604.test.js || exit 1
node tests/office_time_on_wo_r605.test.js || exit 1
node tests/nav_stars_visible_r607.test.js || exit 1
node tests/leads_structure_r608.test.js || exit 1
node tests/leads_team_r609.test.js || exit 1
node tests/leads_story_fixes_r610.test.js || exit 1
node tests/typeahead_click_access_order_r611.test.js || exit 1
node tests/lead_window_inventory_mirror_r612.test.js || exit 1
node tests/leads_convert_stage_alert_r613.test.js || exit 1
node tests/leads_board_look_r614.test.js || exit 1
node tests/invoice_overdue_rule_r618.test.js || exit 1
node tests/view_as_access_r619.test.js || exit 1
node tests/pay_money_split_r620.test.js || exit 1
node tests/view_as_no_fake_save_r621.test.js || exit 1
node tests/wo_print_dawn_r622.test.js || exit 1
node tests/wo_multi_status_r623.test.js || exit 1
node tests/overnight_leave_r628.test.js || exit 1
node tests/no_margin_permission_r636.test.js || exit 1
node tests/margin_floor_rules_r637.test.js || exit 1
node tests/labor_only_standard_rate_r638.test.js || exit 1
node tests/below_floor_flag_real_r639.test.js || exit 1
node tests/labor_every_quote_dcc_default_r640.test.js || exit 1
node tests/discount_needs_approval_r641.test.js || exit 1
node tests/permissions_not_roles_quoting_r642.test.js || exit 1
node tests/tool_rule_statuses_r643.test.js || exit 1
node tests/fixed_price_floor_lock_r644.test.js || exit 1
node tests/start_margin_viewas_autosave_r645.test.js || exit 1
node tests/placeholders_not_data_r646.test.js || exit 1
node tests/invoicing_money_r648.test.js || exit 1
node tests/invoice_from_wo_r649.test.js || exit 1
node tests/invoice_tiles_overdue_r650.test.js || exit 1
node tests/unvoid_relink_overdue_r651.test.js || exit 1
node tests/invoice_zero_line_r652.test.js || exit 1
node tests/quick_sale_r653.test.js || exit 1
node tests/customer_counts_r654.test.js || exit 1
node tests/menu_regroup_r655.test.js || exit 1
node tests/settings_go_buttons_r656.test.js || exit 1
node tests/quick_sale_fixes_r657.test.js || exit 1
node tests/invoice_editor_paper_r658.test.js || exit 1
node tests/work_tracking_stage_a_r660.test.js || exit 1
node tests/work_tracking_r661.test.js || exit 1
node tests/work_tracking_stage_b_r662.test.js || exit 1
node tests/work_tracking_r663.test.js || exit 1
node tests/work_tracking_report_r664.test.js || exit 1
node tests/work_tracking_report_r666.test.js || exit 1
node tests/work_tracking_field_r667.test.js || exit 1
node tests/work_tracking_field_keep_r668.test.js || exit 1
node tests/work_tracking_r670.test.js || exit 1
node tests/work_tracking_r671.test.js || exit 1
node tests/alert_budget_bcc_r673.test.js || exit 1
node tests/notifrules_settings_save_r674.test.js || exit 1
node tests/no_window_db_r675.test.js || exit 1
node tests/settings_no_clobber_r676.test.js || exit 1
node tests/settings_keep_newer_refill_r677.test.js || exit 1
node tests/settings_permissions_crosstab_r678.test.js || exit 1
node tests/security_foundation_r679.test.js || exit 1
node tests/job_profit_r682.test.js || exit 1
echo "── r684 Job Builder (preview count = create count, numbering, standards on the server) ──"; node tests/wtbuilder_r684.test.js || exit 1
echo "── r686 sign-in clears the password box ──"; node tests/signin_clears_password_r686.test.js || exit 1
echo "── r687 reach-list fixes (drag fill, finger drag, next number, row ✕, dialog on top, WO link list, catalog/templates, dark dialogs) ──"; node tests/reach_fixes_r687.test.js || exit 1
echo "── r688 Work Tracking dark mode (list, page, phase bars) ──"; node tests/wt_dark_mode_r688.test.js || exit 1
echo "── r689 Work Tracking dead spot, failed refresh, out-of-date build, Field View online label ──"; node tests/wt_dead_spot_r689.test.js || exit 1
echo "── r690 Confirm screen: by-tech buttons, confirmed items stay on screen, office counts labelled ──"; node tests/wt_confirm_by_tech_r690.test.js || exit 1
echo "── r692 Batch A: screen pills, floor bar in words, Tap to complete / Done dashed / solid, 🚩 per room ──"; node tests/wt_batch_a_r692.test.js || exit 1
echo "── r694 Batch B rules: verify retired, confirm + order switches, a fix needs a photo ──"; node tests/wt_rules_r694.test.js || exit 1
echo "── r695 Batch C: work order required + team from the work order ──"; node tests/wt_wo_anchor_r695.test.js || exit 1
echo "── r696 photo before Test & Label (per item type) ──"; node tests/wt_photo_tl_r696.test.js || exit 1
echo "── r697 Batch D: hand out work, To do, room squares, done → what next ──"; node tests/wt_handout_r697.test.js || exit 1
echo "── r698 Batch E: your own words for steps and statuses ──"; node tests/wt_words_r698.test.js || exit 1
echo "── r699 work order Phases tab counts the job ──"; node tests/wo_phases_tab_r699.test.js || exit 1
echo "── r700 hand-out whole job, To do goes, words on every screen ──"; node tests/wt_fixes_r700.test.js || exit 1
echo "── r701 quote line drag, Templates button, tiles + tools follow permissions ──"; node tests/eric_fixes_r701.test.js || exit 1
echo "── r702 job setup interview ──"; node tests/wt_interview_r702.test.js || exit 1
echo "── r703 floor plans ──"; node tests/wt_floor_plans_r703.test.js || exit 1
echo "── r704 margin start + Job Type outline ──"; node tests/margin_start_r704.test.js || exit 1
echo "── r705 approved below floor + approve on the spot ──"; node tests/approved_below_floor_r705.test.js || exit 1
echo "── r706 floor note hidden when approved ──"; node tests/floor_note_hidden_when_approved_r706.test.js || exit 1
echo "── r707 internal copy discount off MSRP ──"; node tests/internal_vendor_discount_r707.test.js || exit 1
echo "── r708 Backtrack ──"; node tests/backtrack_r708.test.js || exit 1
echo "── r710 terms pick list + header ──"; node tests/terms_pick_header_r710.test.js || exit 1
echo "── r711 line items table width ──"; node tests/li_table_fixed_r711.test.js || exit 1
echo "── r712 money boxes ──"; node tests/li_money_r712.test.js || exit 1
echo "── r715 reopen after refresh ──"; node tests/reopen_after_refresh_r715.test.js || exit 1
echo "── r717 renew an expired quote ──"; node tests/renew_expired_r717.test.js || exit 1
echo "── r718 new quote blank + internal notes ──"; node tests/new_quote_and_int_notes_r718.test.js || exit 1
echo "── r719 quote save merge + phone on proposals ──"; node tests/quote_merge_r719.test.js || exit 1
echo "── r721 audit log ──"; node tests/audit_log_r721.test.js || exit 1
echo "── r725 dashboard reset narrow layout ──"; node tests/dash_reset_narrow_r725.test.js || exit 1
echo "── r729 quote zero totals ──"; node tests/quote_zero_totals_r729.test.js || exit 1
echo "── r734 WO date opened ──"; node tests/wo_date_opened_r734.test.js || exit 1
echo "── r735 link integrity build 1 ──"; node tests/link_integrity_b1_r735.test.js || exit 1
echo "── r737 link guards ──"; node tests/link_guards_r737.test.js || exit 1
