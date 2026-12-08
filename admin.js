(function () {
    var byId = ER.byId;
    var PASSWORD_KEY = 'staffFormsAdminPassword';
    var VERSION = '20261208c';
    var adminPassword = '';
    var reports = [];
    var roster = [];
    var locations = [];
    var descriptions = [];
    var reportLimit = 100;
    var rosterLimit = 100;
    var locationLimit = 100;
    var descriptionLimit = 100;
    var rosterPreview = [];
    var currentRecordId = '';
    var sortKey = 'time';
    var sortDir = -1;

    function setLoginStatus(text) {
        byId('loginStatus').textContent = text || '';
    }

    function setReportsStatus(text) {
        byId('reportsStatus').textContent = text || '';
    }

    function setRosterStatus(text) {
        byId('rosterStatus').textContent = text || '';
    }

    function setListsStatus(text) {
        byId('listsStatus').textContent = text || '';
    }

    function setTableStatus(text) {
        byId('tableStatus').textContent = text || '';
    }

    function readSharedPassword() {
        try {
            return sessionStorage.getItem(PASSWORD_KEY) || '';
        } catch (err) {
            return '';
        }
    }

    function storeSharedPassword(value) {
        try {
            if (value) sessionStorage.setItem(PASSWORD_KEY, value);
            else sessionStorage.removeItem(PASSWORD_KEY);
        } catch (err) {}
    }

    function getPassword() {
        return String(byId('password').value || adminPassword || '').trim();
    }

    function showAdmin() {
        byId('loginPanel').classList.add('hidden');
        byId('adminArea').classList.remove('hidden');
        setLoginStatus('');
    }

    function lower(value) {
        return String(value == null ? '' : value).toLowerCase();
    }

    function rowTime(row) {
        var time = Date.parse(row[0]);
        return isNaN(time) ? 0 : time;
    }

    function sortNewest(rows) {
        return rows.slice().sort(function (a, b) {
            return rowTime(b) - rowTime(a);
        });
    }

    function truncate(text, max) {
        var value = String(text == null ? '' : text);
        if (value.length <= max) return value;
        return value.slice(0, max - 1) + '\u2026';
    }

    function updateStats() {
        var photos = 0;
        for (var i = 0; i < reports.length; i++) {
            if (String(reports[i][10] || '').trim()) photos++;
        }
        byId('statReports').textContent = String(reports.length);
        byId('statPhotos').textContent = String(photos);
        byId('statRoster').textContent = String(roster.length);
        byId('statLists').textContent = String(locations.length + descriptions.length);
    }

    function loadAll() {
        var password = getPassword();
        if (!password) {
            setLoginStatus('Enter the admin password.');
            return;
        }
        if (!ER.configOk()) {
            setLoginStatus('The backend URL is not set. Open config.js and paste the Apps Script /exec URL.');
            return;
        }
        adminPassword = password;
        setLoginStatus('Loading...');
        var remaining = 3;
        var failures = 0;
        var shown = false;
        var lastError = '';

        // Only a password-protected action may unlock the admin area. The
        // passwordless lists call must never grant access.
        function finish(needsPassword, success, message) {
            if (success && needsPassword) {
                if (!shown) {
                    shown = true;
                    showAdmin();
                    storeSharedPassword(adminPassword);
                }
            } else if (!success) {
                failures++;
                if (message) lastError = message;
            }
            remaining--;
            if (remaining > 0) return;
            if (!shown) {
                adminPassword = '';
                setLoginStatus(lastError || 'Could not reach the server. Check config.js and your connection.');
                return;
            }
            updateStats();
            setLoginStatus('');
            if (failures) setReportsStatus('Some data could not be loaded. Try Refresh all.');
        }

        ER.jsonpGet({ action: 'list', password: password }, function (data) {
            if (data && data.ok) {
                reports = sortNewest(data.rows || []);
                reportLimit = 100;
                populateFilters();
                renderReports();
                finish(true, true);
            } else {
                finish(true, false, data && data.error);
            }
        }, function () {
            finish(true, false);
        });

        ER.jsonpGet({ action: 'roster', password: password }, function (data) {
            if (data && data.ok) {
                roster = data.rows || [];
                rosterLimit = 100;
                renderRoster();
                finish(true, true);
            } else {
                finish(true, false, data && data.error);
            }
        }, function () {
            finish(true, false);
        });

        ER.jsonpGet({ action: 'lists' }, function (data) {
            if (data && data.ok) {
                locations = data.locations || [];
                descriptions = data.descriptions || [];
                locationLimit = 100;
                descriptionLimit = 100;
                renderLists();
                finish(false, true);
            } else {
                finish(false, false, data && data.error);
            }
        }, function () {
            finish(false, false);
        });
    }

    function loadReports(quiet, done) {
        if (!adminPassword) return;
        if (!quiet) setReportsStatus('Loading reports...');
        ER.jsonpGet({ action: 'list', password: adminPassword }, function (data) {
            if (data && data.ok) {
                reports = sortNewest(data.rows || []);
                populateFilters();
                renderReports();
                updateStats();
                if (!quiet) setReportsStatus('Reports refreshed. Newest reports are shown first.');
                if (done) done(true);
            } else {
                if (!quiet) setReportsStatus((data && data.error) || 'Could not load reports.');
                if (done) done(false);
            }
        }, function () {
            if (!quiet) setReportsStatus('Could not load reports. Check your connection.');
            if (done) done(false);
        });
    }

    function loadRoster(quiet, done) {
        if (!adminPassword) return;
        if (!quiet) setRosterStatus('Loading roster...');
        ER.jsonpGet({ action: 'roster', password: adminPassword }, function (data) {
            if (data && data.ok) {
                roster = data.rows || [];
                renderRoster();
                updateStats();
                if (!quiet) setRosterStatus(roster.length + ' staff member(s) loaded.');
                if (done) done(true);
            } else {
                if (!quiet) setRosterStatus((data && data.error) || 'Could not load the roster.');
                if (done) done(false);
            }
        }, function () {
            if (!quiet) setRosterStatus('Could not load the roster. Check your connection.');
            if (done) done(false);
        });
    }

    function loadLists(quiet, done) {
        ER.jsonpGet({ action: 'lists' }, function (data) {
            if (data && data.ok) {
                locations = data.locations || [];
                descriptions = data.descriptions || [];
                renderLists();
                updateStats();
                if (!quiet) setListsStatus('Dropdown lists refreshed.');
                if (done) done(true);
            } else {
                if (!quiet) setListsStatus((data && data.error) || 'Could not load the lists.');
                if (done) done(false);
            }
        }, function () {
            if (!quiet) setListsStatus('Could not load the lists. Check your connection.');
            if (done) done(false);
        });
    }

    function loadCheckerAccess() {
        if (!adminPassword) return;
        byId('checkerAccessState').textContent = 'Loading checker access...';
        byId('checkerAccessState').className = 'hint';
        ER.jsonpGet({ action: 'checkerAdmin', password: adminPassword }, function (data) {
            if (data && data.ok) {
                byId('checkerAccessState').textContent = data.required
                    ? 'Checker access is ON. Checkers must enter their staff number and the code.'
                    : 'Checker access is OFF. Anyone with the form link can submit.';
                byId('checkerAccessState').className = 'hint ' + (data.required ? 'ok' : 'error');
                byId('checkerCodeInput').value = data.code || '';
                setCheckerCodeStatus(data.required ? 'Checker access is on.' : 'Checker access is off.');
            } else {
                byId('checkerAccessState').textContent = (data && data.error) || 'Could not load checker access.';
                byId('checkerAccessState').className = 'hint error';
            }
        }, function () {
            byId('checkerAccessState').textContent = 'Could not reach the server. Check your connection.';
            byId('checkerAccessState').className = 'hint error';
        });
    }

    function saveCheckerCode(code) {
        var value = String(code || '').trim();
        if (value && value.length < 6) {
            setCheckerCodeStatus('Use at least 6 characters for the access code.');
            return;
        }
        setCheckerCodeStatus('Saving...');
        ER.postPayload({
            action: 'saveCheckerCode',
            password: adminPassword,
            code: value
        }, function (ok) {
            if (!ok) {
                setCheckerCodeStatus('Could not send the change. Check your connection.');
                return;
            }
            setCheckerCodeStatus('Saved. Confirming...');
            setTimeout(loadCheckerAccess, 900);
        });
    }

    function setCheckerCodeStatus(text) {
        byId('checkerCodeStatus').textContent = text || '';
    }

    function refreshAll() {
        if (!adminPassword) return;
        setReportsStatus('Refreshing reports, roster, and lists...');
        setRosterStatus('Refreshing roster...');
        setListsStatus('Refreshing lists...');
        loadReports(true, function () {});
        loadRoster(true, function () {});
        loadLists(true, function () {});
        setTimeout(function () {
            setReportsStatus('All data refreshed.');
            setRosterStatus(roster.length + ' staff member(s) loaded.');
            setListsStatus('Dropdown lists refreshed.');
        }, 1200);
    }

    function reportMatches(row, query) {
        if (!query) return true;
        var values = [
            row[0], ER.formatTimestamp(row[0]), row[1], ER.formatDate(row[1]),
            row[2], row[3], row[4], row[5], row[6], row[7], row[8], row[9],
            row[18], row[19]
        ];
        for (var i = 0; i < values.length; i++) {
            if (lower(values[i]).indexOf(query) > -1) return true;
        }
        return false;
    }

    function field(row, index) {
        return String(row[index] == null ? '' : row[index]).trim();
    }

    function normalizeDate(value) {
        var match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || '').trim());
        return match ? match[1] + '-' + match[2] + '-' + match[3] : '';
    }

    function collectOptions(index, allowed) {
        var seen = {};
        var values = [];
        reports.forEach(function (row) {
            if (allowed && !allowed(row)) return;
            var value = field(row, index);
            if (!value) return;
            var key = lower(value);
            if (seen[key]) return;
            seen[key] = true;
            values.push(value);
        });
        values.sort(function (a, b) {
            return a.localeCompare(b, undefined, { sensitivity: 'base' });
        });
        return values;
    }

    function fillSelect(id, values, allLabel) {
        var select = byId(id);
        var current = select.value;
        var html = '<option value="">' + allLabel + '</option>';
        values.forEach(function (value) {
            html += '<option value="' + ER.escapeHtml(value) + '">' + ER.escapeHtml(value) + '</option>';
        });
        select.innerHTML = html;
        if (current && values.indexOf(current) > -1) select.value = current;
    }

    function rebuildStaffFilter() {
        var shift = byId('filterShift').value;
        var names = collectOptions(3, function (row) {
            return !shift || field(row, 4) === shift;
        });
        fillSelect('filterStaff', names, 'All staff');
    }

    function populateFilters() {
        var shift = byId('filterShift').value;
        fillSelect('filterShift', collectOptions(4), 'All shifts');
        if (shift) byId('filterShift').value = shift;
        rebuildStaffFilter();
    }

    function filteredReports() {
        var query = lower(byId('rowSearch').value).trim();
        var shift = byId('filterShift').value;
        var staff = byId('filterStaff').value;
        var date = byId('filterDate').value;
        var rows = reports.filter(function (row) {
            if (shift && field(row, 4) !== shift) return false;
            if (staff && field(row, 3) !== staff) return false;
            if (date && normalizeDate(row[1]) !== date) return false;
            return reportMatches(row, query);
        });
        return sortReports(rows);
    }

    function sortValue(row) {
        if (sortKey === 'shift') return lower(field(row, 4));
        if (sortKey === 'staff') return lower(field(row, 3));
        if (sortKey === 'receipt') return normalizeDate(row[1]);
        return rowTime(row);
    }

    function sortReports(rows) {
        return rows.slice().sort(function (a, b) {
            var av = sortValue(a);
            var bv = sortValue(b);
            if (av < bv) return -sortDir;
            if (av > bv) return sortDir;
            return rowTime(b) - rowTime(a);
        });
    }

    function updateSortHeaders() {
        var buttons = document.querySelectorAll('.sort-btn');
        for (var i = 0; i < buttons.length; i++) {
            var key = buttons[i].getAttribute('data-sort');
            var active = key === sortKey;
            buttons[i].classList.toggle('active', active);
            var arrow = buttons[i].querySelector('.sort-arrow');
            if (arrow) arrow.textContent = active ? (sortDir === 1 ? '\u25b2' : '\u25bc') : '';
        }
    }

    function filterSummary() {
        var parts = [];
        var shift = byId('filterShift').value;
        var staff = byId('filterStaff').value;
        var date = byId('filterDate').value;
        var query = byId('rowSearch').value.trim();
        if (shift) parts.push('Shift: ' + shift);
        if (staff) parts.push('Staff: ' + staff);
        if (date) parts.push('Receipt date: ' + ER.formatDate(date));
        if (query) parts.push('Search: ' + query);
        return parts.length ? parts.join('  |  ') : 'All reports';
    }

    function renderReports() {
        var filtered = filteredReports();
        var visible = filtered.slice(0, reportLimit);
        var html = '';
        visible.forEach(function (row) {
            var urls = reportPhotoUrls(row);
            var imageUrl = urls[0] || '';
            var thumb = imageUrl ? ER.driveThumb(imageUrl, 200) : '';
            var photoCell = imageUrl
                ? '<a href="' + ER.escapeHtml(imageUrl) + '" target="_blank" rel="noopener">' +
                  (thumb ? '<img class="thumb" src="' + ER.escapeHtml(thumb) + '" alt="Report photo">' : 'Open photo') +
                  '</a>' + (urls.length > 1 ? '<span class="photo-count">+' + (urls.length - 1) + '</span>' : '')
                : '<span class="muted">No photo</span>';
            var remarks = String(row[9] || '');
            var checkerNo = field(row, 18);
            var checkerName = field(row, 19);
            var checkerCell = checkerNo
                ? ER.escapeHtml(checkerNo) + (checkerName ? ' &middot; ' + ER.escapeHtml(checkerName) : '')
                : '<span class="muted">&mdash;</span>';
            html += '<tr>' +
                '<td>' + ER.escapeHtml(ER.formatTimestamp(row[0])) + '</td>' +
                '<td>' + ER.escapeHtml(ER.formatDate(row[1])) + '</td>' +
                '<td>' + ER.escapeHtml(row[2]) + '</td>' +
                '<td>' + ER.escapeHtml(row[3]) + '</td>' +
                '<td>' + ER.escapeHtml(row[4]) + '</td>' +
                '<td>' + ER.escapeHtml(row[5]) + '</td>' +
                '<td>' + ER.escapeHtml(row[6]) + '</td>' +
                '<td>' + ER.escapeHtml(row[7]) + '</td>' +
                '<td class="wrap">' + ER.escapeHtml(row[8]) + '</td>' +
                '<td class="wrap" title="' + ER.escapeHtml(remarks) + '">' + ER.escapeHtml(truncate(remarks, 90)) + '</td>' +
                '<td>' + checkerCell + '</td>' +
                '<td>' + photoCell + '</td>' +
                '<td><div class="row-actions">' +
                '<button type="button" class="mini" data-action="view" data-id="' + ER.escapeHtml(row[12]) + '">View</button>' +
                '<button type="button" class="mini" data-action="print" data-id="' + ER.escapeHtml(row[12]) + '">Print</button>' +
                '<button type="button" class="mini danger" data-action="delete" data-id="' + ER.escapeHtml(row[12]) + '">Delete</button>' +
                '</div></td>' +
                '</tr>';
        });
        if (!html) {
            html = '<tr><td colspan="13" class="empty">No reports found.</td></tr>';
        }
        byId('reportRows').innerHTML = html;
        var hasFilter = byId('filterShift').value || byId('filterStaff').value ||
            byId('filterDate').value || lower(byId('rowSearch').value).trim();
        byId('rowCount').textContent = hasFilter
            ? visible.length + ' of ' + filtered.length + ' matching report(s)'
            : reports.length + ' report(s)';
        byId('rowsMoreWrap').classList.toggle('hidden', filtered.length <= visible.length);
        byId('btn-rows-more').textContent = 'Show more reports (' + Math.max(0, filtered.length - visible.length) + ' left)';
    }

    function findReport(id) {
        for (var i = 0; i < reports.length; i++) {
            if (String(reports[i][12]) === String(id)) return reports[i];
        }
        return null;
    }

    // A report can carry several photos; the sheet stores one URL per line.
    function reportPhotoUrls(row) {
        return String(row[10] || '')
            .split(/[\r\n]+/)
            .map(function (item) { return String(item || '').trim(); })
            .filter(function (item) { return !!item; });
    }

    var DESTINATION_NAMES = {
        drive: 'Admin list only',
        webhook: 'Webhook / REST endpoint',
        s3: 'Amazon S3',
        azure: 'Azure Blob Storage',
        gcs: 'Google Cloud Storage',
        slack: 'Slack',
        jira: 'Jira',
        notion: 'Notion'
    };

    function destinationName(row) {
        var id = String(row[14] || '').trim() || 'drive';
        return DESTINATION_NAMES[id] || id;
    }

    function destinationStatusText(row) {
        var status = String(row[15] || '').trim();
        if (!status) return 'Not tracked';
        if (status === 'archived') return 'Saved (admin only)';
        if (status === 'sent') return 'Delivered';
        if (status === 'partial') return 'Delivered with warnings';
        if (status === 'failed') return 'Delivery failed';
        return status;
    }

    function recordField(label, value, full) {
        return '<div class="record-item' + (full ? ' full' : '') + '">' +
            '<span class="label">' + ER.escapeHtml(label) + '</span>' +
            '<span class="value">' + ER.escapeHtml(value || '') + '</span>' +
            '</div>';
    }

    function openRecord(id) {
        var row = findReport(id);
        if (!row) {
            setReportsStatus('That report could not be found. Refresh the list.');
            return;
        }
        currentRecordId = String(id);
        var urls = reportPhotoUrls(row);
        var html = '<div class="record-grid">' +
            recordField('Timestamp', ER.formatTimestamp(row[0])) +
            recordField('Receipt Date', ER.formatDate(row[1])) +
            recordField('Staff No.', row[2]) +
            recordField('Staff Name', row[3]) +
            recordField('Shift', row[4]) +
            recordField('Location', row[5]) +
            recordField('Receipt Ref. #', row[6]) +
            recordField('UIN #', row[7]) +
            recordField('Error Description', row[8], true) +
            recordField('Remarks', row[9], true) +
            recordField('Checker Staff No.', row[18] || 'Not recorded') +
            recordField('Checker Name', row[19] || 'Not recorded') +
            recordField('Destination', destinationName(row)) +
            recordField('Delivery status', destinationStatusText(row)) +
            (String(row[16] || '').trim() ? recordField('Delivery ref', row[16], true) : '') +
            (String(row[17] || '').trim() ? recordField('Delivery error', row[17], true) : '') +
            '</div>';
        if (urls.length) {
            html += '<div class="record-images">';
            urls.forEach(function (url, index) {
                var thumb = ER.driveThumb(url, 1000);
                html += '<div class="record-image">' +
                    (thumb ? '<img src="' + ER.escapeHtml(thumb) + '" alt="Report photo ' + (index + 1) + '">' : '') +
                    '<a href="' + ER.escapeHtml(url) + '" target="_blank" rel="noopener">Open photo ' + (index + 1) + ' (original)</a>' +
                    '</div>';
            });
            html += '</div>';
        } else {
            html += '<p class="toolbar-note">No photo was attached to this report.</p>';
        }
        html += '<div class="modal-actions">' +
            '<button type="button" class="btn primary" data-print-record="' + ER.escapeHtml(currentRecordId) + '">Print report</button>' +
            '<button type="button" class="btn secondary" id="btn-record-close-bottom">Close</button>' +
            '</div>';
        byId('recordBody').innerHTML = html;
        byId('recordModal').classList.remove('hidden');
        var bottomClose = byId('btn-record-close-bottom');
        if (bottomClose) bottomClose.addEventListener('click', closeRecord);
    }

    function closeRecord() {
        byId('recordModal').classList.add('hidden');
        byId('recordBody').innerHTML = '';
        currentRecordId = '';
    }

    function printRecord(id) {
        var row = findReport(id);
        if (!row) {
            setReportsStatus('That report could not be found. Refresh the list.');
            return;
        }
        setPrintOrientation(false);
        var urls = reportPhotoUrls(row);
        var html = '<img class="print-logo" src="assets/logo.png" alt="Company logo">' +
            '<h1>ERROR REPORT FORM</h1>' +
            '<p class="print-sub">Submitted ' + ER.escapeHtml(ER.formatTimestamp(row[0])) + '</p>' +
            '<table>' +
            '<tr><th>Receipt Date</th><td>' + ER.escapeHtml(ER.formatDate(row[1])) + '</td></tr>' +
            '<tr><th>Staff No.</th><td>' + ER.escapeHtml(row[2]) + '</td></tr>' +
            '<tr><th>Staff Name</th><td>' + ER.escapeHtml(row[3]) + '</td></tr>' +
            '<tr><th>Shift</th><td>' + ER.escapeHtml(row[4]) + '</td></tr>' +
            '<tr><th>Location</th><td>' + ER.escapeHtml(row[5]) + '</td></tr>' +
            '<tr><th>Receipt Ref. #</th><td>' + ER.escapeHtml(row[6]) + '</td></tr>' +
            '<tr><th>UIN #</th><td>' + ER.escapeHtml(row[7]) + '</td></tr>' +
            '<tr><th>Error Description</th><td>' + ER.escapeHtml(row[8]) + '</td></tr>' +
            '<tr><th>Remarks</th><td>' + ER.escapeHtml(row[9]) + '</td></tr>' +
            '<tr><th>Checker Staff No.</th><td>' + ER.escapeHtml(row[18] || 'Not recorded') + '</td></tr>' +
            '<tr><th>Checker Name</th><td>' + ER.escapeHtml(row[19] || 'Not recorded') + '</td></tr>' +
            '<tr><th>Destination</th><td>' + ER.escapeHtml(destinationName(row)) + '</td></tr>' +
            '<tr><th>Delivery status</th><td>' + ER.escapeHtml(destinationStatusText(row)) + '</td></tr>' +
            (String(row[17] || '').trim() ? '<tr><th>Delivery error</th><td>' + ER.escapeHtml(row[17]) + '</td></tr>' : '') +
            '</table>';
        if (urls.length) {
            html += '<div class="print-image">';
            urls.forEach(function (url, index) {
                var thumb = ER.driveThumb(url, 1400);
                html += '<div class="print-photo-block">' +
                    (thumb ? '<img class="print-photo" src="' + ER.escapeHtml(thumb) + '" alt="Report photo ' + (index + 1) + '">' : '') +
                    '<p>Photo ' + (index + 1) + ' of ' + urls.length + '</p>' +
                    '</div>';
            });
            html += '</div>';
        }
        html += '<p class="print-foot">Printed from the Error Report Form admin page.</p>';
        byId('printSheet').innerHTML = html;

        var printImages = byId('printSheet').querySelectorAll('.print-photo');
        var printed = false;
        function go() {
            if (printed) return;
            printed = true;
            setTimeout(function () {
                window.print();
            }, 250);
        }
        if (printImages.length) {
            var pending = printImages.length;
            function done() {
                pending--;
                if (pending <= 0) go();
            }
            for (var p = 0; p < printImages.length; p++) {
                printImages[p].onload = done;
                printImages[p].onerror = done;
            }
            setTimeout(go, 2500);
        } else {
            setTimeout(go, 120);
        }
    }

    function deleteReport(id) {
        var row = findReport(id);
        if (!row) return;
        var label = String(row[3] || row[2] || 'this report');
        if (!window.confirm('Delete the error report for ' + label + '? This cannot be undone.')) return;
        setReportsStatus('Deleting report...');
        ER.postPayload({ action: 'delete', password: adminPassword, id: id }, function (ok) {
            if (!ok) {
                setReportsStatus('Could not delete the report. Check your connection.');
                return;
            }
            reports = reports.filter(function (item) {
                return String(item[12]) !== String(id);
            });
            populateFilters();
            renderReports();
            updateStats();
            setReportsStatus('Report deleted. Confirming...');
            setTimeout(function () {
                loadReports(true, function (success) {
                    setReportsStatus(success ? 'Report deleted.' : 'Deleted, but the list could not be refreshed.');
                });
            }, 1400);
        });
    }

    function csvCell(value) {
        var text = String(value == null ? '' : value);
        if (/[",\n\r]/.test(text)) {
            return '"' + text.replace(/"/g, '""') + '"';
        }
        return text;
    }

    function exportCsv() {
        var filtered = filteredReports();
        var headers = ['Timestamp', 'Receipt Date', 'Staff No.', 'Staff Name', 'Shift',
            'Location', 'Receipt Ref. #', 'UIN #', 'Error Description', 'Remarks',
            'Photo URL', 'Photo Name', 'ID', 'Destination', 'Delivery Status', 'Delivery Ref', 'Delivery Error',
            'Checker Staff No.', 'Checker Name'];
        var lines = [headers.map(csvCell).join(',')];
        filtered.forEach(function (row) {
            lines.push([
                row[0], ER.formatDate(row[1]), row[2], row[3], row[4], row[5], row[6],
                row[7], row[8], row[9], row[10], row[11], row[12],
                destinationName(row), destinationStatusText(row), row[16], row[17],
                row[18], row[19]
            ].map(csvCell).join(','));
        });
        var blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.download = 'error_reports_' + ER.todayValue().replace(/-/g, '') + '.csv';
        link.href = url;
        link.click();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 1000);
        setReportsStatus('CSV exported (' + filtered.length + ' report(s)).');
    }

    function setPrintOrientation(landscape) {
        var style = byId('printPageSize');
        if (!style) {
            style = document.createElement('style');
            style.id = 'printPageSize';
            document.head.appendChild(style);
        }
        style.textContent = landscape
            ? '@page { size: A4 landscape; margin: 10mm; }'
            : '@page { size: A4 portrait; margin: 14mm; }';
    }

    function buildPrintTable() {
        var rows = filteredReports();
        var html = '<img class="print-logo" src="assets/logo.png" alt="Company logo">' +
            '<h1>ERROR REPORTS</h1>' +
            '<p class="print-sub">' + ER.escapeHtml(filterSummary()) + '</p>' +
            '<p class="print-meta">' + rows.length + ' report(s) &middot; Generated ' +
            ER.escapeHtml(ER.nowStamp()) + '</p>' +
            '<table class="print-table">' +
            '<thead><tr>' +
            '<th>Timestamp</th><th>Receipt Date</th><th>Staff No.</th><th>Staff Name</th><th>Shift</th>' +
            '<th>Location</th><th>Receipt Ref. #</th><th>UIN #</th><th>Error Description</th><th>Remarks</th><th>Checker</th><th>Photo</th>' +
            '</tr></thead><tbody>';
        rows.forEach(function (row) {
            html += '<tr>' +
                '<td>' + ER.escapeHtml(ER.formatTimestamp(row[0])) + '</td>' +
                '<td>' + ER.escapeHtml(ER.formatDate(row[1])) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 2)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 3)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 4)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 5)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 6)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 7)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 8)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 9)) + '</td>' +
                '<td>' + ER.escapeHtml(field(row, 18)) + (field(row, 19) ? ' &middot; ' + ER.escapeHtml(field(row, 19)) : '') + '</td>' +
                '<td>' + (field(row, 10) ? 'Yes' : 'No') + '</td>' +
                '</tr>';
        });
        html += '</tbody></table>' +
            '<p class="print-count">' + rows.length +
            ' report(s) shown. Printed from the Error Report Form admin page.</p>';
        return html;
    }

    function printTable() {
        var rows = filteredReports();
        if (!rows.length) {
            setTableStatus('No reports match the current filters.');
            return;
        }
        setPrintOrientation(true);
        byId('printSheet').innerHTML = buildPrintTable();
        setTableStatus(rows.length + ' report(s) opened in the print dialog.');
        setTimeout(function () {
            window.print();
        }, 400);
    }

    function exportExcel() {
        if (!window.XLSX) {
            setTableStatus('The Excel writer is unavailable. Reload the page.');
            return;
        }
        var rows = filteredReports();
        if (!rows.length) {
            setTableStatus('No reports match the current filters.');
            return;
        }
        var data = [['Timestamp', 'Receipt Date', 'Staff No.', 'Staff Name', 'Shift', 'Location',
            'Receipt Ref. #', 'UIN #', 'Error Description', 'Remarks', 'Photo URL', 'Photo Name', 'ID',
            'Destination', 'Delivery Status', 'Delivery Ref', 'Delivery Error',
            'Checker Staff No.', 'Checker Name']];
        rows.forEach(function (row) {
            data.push([
                ER.formatTimestamp(row[0]), ER.formatDate(row[1]), field(row, 2), field(row, 3),
                field(row, 4), field(row, 5), field(row, 6), field(row, 7),
                field(row, 8), field(row, 9), field(row, 10), field(row, 11), field(row, 12),
                destinationName(row), destinationStatusText(row), field(row, 16), field(row, 17),
                field(row, 18), field(row, 19)
            ]);
        });
        var sheet = XLSX.utils.aoa_to_sheet(data);
        sheet['!cols'] = [
            { wch: 20 }, { wch: 13 }, { wch: 11 }, { wch: 22 }, { wch: 9 }, { wch: 18 },
            { wch: 16 }, { wch: 14 }, { wch: 32 }, { wch: 38 }, { wch: 42 }, { wch: 26 }, { wch: 20 },
            { wch: 22 }, { wch: 20 }, { wch: 30 }, { wch: 40 }, { wch: 18 }, { wch: 24 }
        ];
        var book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, 'Error Reports');
        XLSX.writeFile(book, 'error_reports_' + ER.todayValue().replace(/-/g, '') + '.xlsx');
        setTableStatus(rows.length + ' report(s) downloaded as an Excel file.');
    }

    function exportPdf() {
        var rows = filteredReports();
        if (!rows.length) {
            setTableStatus('No reports match the current filters.');
            return;
        }
        setPrintOrientation(true);
        byId('printSheet').innerHTML = buildPrintTable();
        setTableStatus('In the print dialog choose "Save as PDF" as the destination to get the PDF file.');
        setTimeout(function () {
            window.print();
        }, 400);
    }

    function rosterMatches(row, query) {
        if (!query) return true;
        return [row[0], row[1], row[2]].some(function (value) {
            return lower(value).indexOf(query) > -1;
        });
    }

    function personalLink(row) {
        var base = window.location.href.split('?')[0].replace('admin.html', 'index.html');
        return base + '?sid=' + encodeURIComponent(row[3] || '') + '&v=' + VERSION;
    }

    function renderRoster() {
        var query = lower(byId('rosterSearch').value).trim();
        var filtered = roster.filter(function (row) {
            return rosterMatches(row, query);
        });
        var visible = filtered.slice(0, rosterLimit);
        var html = '';
        visible.forEach(function (row, index) {
            var originalIndex = roster.indexOf(row);
            var link = personalLink(row);
            html += '<tr>' +
                '<td>' + ER.escapeHtml(row[0]) + '</td>' +
                '<td>' + ER.escapeHtml(row[1]) + '</td>' +
                '<td>' + ER.escapeHtml(row[2]) + '</td>' +
                '<td class="wrap"><input type="text" readonly value="' + ER.escapeHtml(link) + '" style="min-height:34px;padding:5px 7px;font-size:12px"></td>' +
                '<td><button type="button" class="mini" data-roster-action="copy" data-index="' + originalIndex + '">Copy</button></td>' +
                '<td><button type="button" class="mini danger" data-roster-action="delete" data-index="' + originalIndex + '">Delete</button></td>' +
                '</tr>';
        });
        if (!html) html = '<tr><td colspan="6" class="empty">No staff found.</td></tr>';
        byId('rosterRows').innerHTML = html;
        byId('rosterCount').textContent = query
            ? visible.length + ' of ' + filtered.length + ' staff'
            : roster.length + ' staff';
        byId('rosterMoreWrap').classList.toggle('hidden', filtered.length <= visible.length);
        byId('btn-roster-more').textContent = 'Show more staff (' + Math.max(0, filtered.length - visible.length) + ' left)';
    }

    function normalizeHeader(value) {
        return lower(value).replace(/[^a-z0-9]/g, '');
    }

    function parseRosterRows(rows) {
        var staffCol = -1;
        var nameCol = -1;
        var shiftCol = -1;
        var headerIndex = -1;
        var limit = Math.min(rows.length, 10);
        for (var r = 0; r < limit; r++) {
            var source = rows[r] || [];
            var cells = [];
            for (var c = 0; c < source.length; c++) cells.push(normalizeHeader(source[c]));
            for (var i = 0; i < cells.length; i++) {
                if (staffCol < 0 && (cells[i] === 'staffno' || cells[i] === 'staff' || cells[i] === 'staffnumber')) staffCol = i;
                if (nameCol < 0 && (cells[i] === 'name' || cells[i] === 'staffname' || cells[i] === 'employeename' || cells[i] === 'fullname')) nameCol = i;
                if (shiftCol < 0 && cells[i] === 'shift') shiftCol = i;
            }
            if (staffCol >= 0 || nameCol >= 0 || shiftCol >= 0) {
                headerIndex = r;
                break;
            }
        }
        if (headerIndex < 0) {
            headerIndex = 0;
            staffCol = 0;
            nameCol = 1;
            shiftCol = 2;
        }
        var output = [];
        for (var rowIndex = headerIndex + 1; rowIndex < rows.length; rowIndex++) {
            var row = rows[rowIndex] || [];
            var staff = staffCol >= 0 ? String(row[staffCol] || '').trim() : '';
            var name = nameCol >= 0 ? String(row[nameCol] || '').trim() : '';
            var shift = shiftCol >= 0 ? String(row[shiftCol] || '').trim() : '';
            if (staff) output.push({ staff: staff, name: name, shift: shift });
        }
        return output;
    }

    function handleRosterFile(event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;
        if (!window.XLSX) {
            setRosterStatus('The Excel reader is unavailable.');
            return;
        }
        var reader = new FileReader();
        reader.onload = function (e) {
            try {
                var data = new Uint8Array(e.target.result);
                var workbook = XLSX.read(data, { type: 'array' });
                var sheet = workbook.Sheets[workbook.SheetNames[0]];
                var rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
                rosterPreview = parseRosterRows(rows);
                setRosterStatus(rosterPreview.length + ' staff member(s) found. Click Upload roster.');
            } catch (err) {
                rosterPreview = [];
                setRosterStatus('Could not read the file. Use an Excel or CSV file.');
            }
        };
        reader.onerror = function () {
            setRosterStatus('Could not read the file.');
        };
        reader.readAsArrayBuffer(file);
    }

    function uploadRoster() {
        if (!rosterPreview.length) {
            setRosterStatus('Choose an Excel or CSV file first.');
            return;
        }
        setRosterStatus('Uploading ' + rosterPreview.length + ' staff member(s)...');
        ER.postPayload({ action: 'uploadRoster', password: adminPassword, rows: rosterPreview }, function (ok) {
            if (!ok) {
                setRosterStatus('Could not upload the roster. Check your connection.');
                return;
            }
            setRosterStatus('Roster uploaded. Confirming...');
            setTimeout(function () {
                loadRoster(true, function (success) {
                    setRosterStatus(success
                        ? roster.length + ' staff member(s) in the roster.'
                        : 'Roster upload could not be confirmed.');
                });
            }, 1600);
        });
    }

    function deleteRosterStaff(index) {
        var row = roster[index];
        if (!row) return;
        var label = String(row[0] || 'this staff member');
        if (!window.confirm('Delete ' + label + ' from the roster? Their personal link will stop working.')) return;
        setRosterStatus('Deleting staff member...');
        ER.postPayload({ action: 'deleteRoster', password: adminPassword, staff: row[0], linkId: row[3] || '' }, function (ok) {
            if (!ok) {
                setRosterStatus('Could not delete the staff member. Check your connection.');
                return;
            }
            setRosterStatus('Staff member deleted. Confirming...');
            setTimeout(function () {
                loadRoster(true, function (success) {
                    setRosterStatus(success ? 'Staff member deleted.' : 'Delete could not be confirmed.');
                });
            }, 1400);
        });
    }

    function valuesFor(type) {
        return type === 'Location' ? locations : descriptions;
    }

    function setValuesFor(type, values) {
        if (type === 'Location') locations = values;
        else descriptions = values;
    }

    function limitFor(type) {
        return type === 'Location' ? locationLimit : descriptionLimit;
    }

    function configFor(type) {
        if (type === 'Location') {
            return {
                count: 'locationCount', list: 'locationList', more: 'locationMoreWrap',
                moreButton: 'btn-locations-more', search: 'locationSearch', label: 'locations'
            };
        }
        return {
            count: 'descriptionCount', list: 'descriptionList', more: 'descriptionMoreWrap',
            moreButton: 'btn-descriptions-more', search: 'descriptionSearch', label: 'descriptions'
        };
    }

    function renderList(type) {
        var cfg = configFor(type);
        var values = valuesFor(type);
        var query = lower(byId(cfg.search).value).trim();
        var filtered = values.filter(function (value) {
            return !query || lower(value).indexOf(query) > -1;
        });
        var limit = limitFor(type);
        var visible = filtered.slice(0, limit);
        var html = '';
        visible.forEach(function (value) {
            html += '<div class="value-row">' +
                '<span class="value-name">' + ER.escapeHtml(value) + '</span>' +
                '<button type="button" class="mini danger" data-list-delete="' + encodeURIComponent(value) + '" data-list-type="' + type + '">Delete</button>' +
                '</div>';
        });
        if (!html) html = '<div class="empty">No values found.</div>';
        byId(cfg.list).innerHTML = html;
        byId(cfg.count).textContent = String(values.length);
        byId(cfg.more).classList.toggle('hidden', filtered.length <= visible.length);
        byId(cfg.moreButton).textContent = 'Show more ' + cfg.label + ' (' + Math.max(0, filtered.length - visible.length) + ' left)';
    }

    function renderLists() {
        renderList('Location');
        renderList('Error Description');
    }

    function splitValues(text) {
        var parts = String(text || '').split(/[\n\r]+/);
        var output = [];
        var seen = {};
        for (var i = 0; i < parts.length; i++) {
            var value = String(parts[i] || '').trim();
            if (!value) continue;
            var key = value.toLowerCase();
            if (seen[key]) continue;
            seen[key] = true;
            output.push(value);
        }
        return output;
    }

    function addListValues(type, values) {
        values = splitValues(values.join('\n'));
        if (!values.length) {
            setListsStatus('Enter at least one value.');
            return;
        }
        var label = type === 'Location' ? 'location' : 'error description';
        setListsStatus('Saving ' + values.length + ' ' + label + '(s)...');
        ER.postPayload({ action: 'addListValues', password: adminPassword, type: type, values: values }, function (ok) {
            if (!ok) {
                setListsStatus('Could not save the values. Check your connection.');
                return;
            }
            var current = valuesFor(type).slice();
            var existing = {};
            current.forEach(function (value) {
                existing[lower(value)] = true;
            });
            var added = 0;
            values.forEach(function (value) {
                if (!existing[lower(value)]) {
                    existing[lower(value)] = true;
                    current.push(value);
                    added++;
                }
            });
            setValuesFor(type, current);
            renderList(type);
            updateStats();
            setListsStatus(added + ' value(s) added. Confirming...');
            setTimeout(function () {
                loadLists(true, function (success) {
                    setListsStatus(success ? 'Dropdown list updated.' : 'Could not confirm the change.');
                });
            }, 1500);
        });
    }

    function deleteListValue(type, value) {
        var label = type === 'Location' ? 'location' : 'error description';
        if (!window.confirm('Delete "' + value + '" from the ' + label + ' list?')) return;
        setListsStatus('Deleting value...');
        ER.postPayload({ action: 'deleteListValue', password: adminPassword, type: type, value: value }, function (ok) {
            if (!ok) {
                setListsStatus('Could not delete the value. Check your connection.');
                return;
            }
            setValuesFor(type, valuesFor(type).filter(function (item) {
                return lower(item) !== lower(value);
            }));
            renderList(type);
            updateStats();
            setListsStatus('Value deleted. Confirming...');
            setTimeout(function () {
                loadLists(true, function (success) {
                    setListsStatus(success ? 'Dropdown list updated.' : 'Could not confirm the delete.');
                });
            }, 1400);
        });
    }

    function setTab(name) {
        var tabs = document.querySelectorAll('.tab');
        for (var i = 0; i < tabs.length; i++) {
            tabs[i].classList.toggle('active', tabs[i].getAttribute('data-tab') === name);
        }
        var panels = ['reports', 'lists', 'roster', 'access'];
        for (var p = 0; p < panels.length; p++) {
            byId('tab-' + panels[p]).classList.toggle('hidden', panels[p] !== name);
        }
    }

    function bindEvents() {
        byId('btn-login').addEventListener('click', loadAll);
        byId('password').addEventListener('keydown', function (event) {
            if (event.key === 'Enter') loadAll();
        });
        byId('btn-logout').addEventListener('click', function () {
            storeSharedPassword('');
            window.location.href = 'https://jpt028.github.io/';
        });

        byId('btn-refresh').addEventListener('click', refreshAll);
        byId('btn-export').addEventListener('click', exportCsv);
        byId('rowSearch').addEventListener('input', function () {
            reportLimit = 100;
            renderReports();
        });
        byId('filterShift').addEventListener('change', function () {
            rebuildStaffFilter();
            reportLimit = 100;
            renderReports();
            setTableStatus('');
        });
        byId('filterStaff').addEventListener('change', function () {
            reportLimit = 100;
            renderReports();
            setTableStatus('');
        });
        byId('filterDate').addEventListener('change', function () {
            reportLimit = 100;
            renderReports();
            setTableStatus('');
        });
        byId('btn-clear-filters').addEventListener('click', function () {
            byId('filterShift').value = '';
            rebuildStaffFilter();
            byId('filterDate').value = '';
            byId('rowSearch').value = '';
            reportLimit = 100;
            renderReports();
            setTableStatus('Filters cleared.');
        });
        byId('btn-print-table').addEventListener('click', printTable);
        byId('btn-excel').addEventListener('click', exportExcel);
        byId('btn-pdf').addEventListener('click', exportPdf);

        var sortButtons = document.querySelectorAll('.sort-btn');
        for (var s = 0; s < sortButtons.length; s++) {
            sortButtons[s].addEventListener('click', function () {
                var key = this.getAttribute('data-sort');
                if (key === sortKey) {
                    sortDir = -sortDir;
                } else {
                    sortKey = key;
                    sortDir = (key === 'time' || key === 'receipt') ? -1 : 1;
                }
                reportLimit = 100;
                renderReports();
                updateSortHeaders();
            });
        }
        byId('btn-rows-more').addEventListener('click', function () {
            reportLimit += 100;
            renderReports();
        });

        byId('reportRows').addEventListener('click', function (event) {
            var button = event.target.closest('button[data-action]');
            if (!button) return;
            var id = button.getAttribute('data-id');
            var action = button.getAttribute('data-action');
            if (action === 'view') openRecord(id);
            else if (action === 'print') printRecord(id);
            else if (action === 'delete') deleteReport(id);
        });

        byId('rosterSearch').addEventListener('input', function () {
            rosterLimit = 100;
            renderRoster();
        });
        byId('btn-roster-more').addEventListener('click', function () {
            rosterLimit += 100;
            renderRoster();
        });
        byId('rosterFile').addEventListener('change', handleRosterFile);
        byId('btn-upload-roster').addEventListener('click', uploadRoster);
        byId('btn-refresh-roster').addEventListener('click', function () {
            loadRoster(false, function () {});
        });
        byId('rosterRows').addEventListener('click', function (event) {
            var button = event.target.closest('button[data-roster-action]');
            if (!button) return;
            var index = parseInt(button.getAttribute('data-index'), 10);
            var action = button.getAttribute('data-roster-action');
            if (action === 'copy') {
                var row = roster[index];
                if (!row) return;
                ER.copyText(personalLink(row), function (copied) {
                    setRosterStatus(copied ? 'Personal link copied.' : 'Could not copy. Select the link and copy it manually.');
                });
            } else if (action === 'delete') {
                deleteRosterStaff(index);
            }
        });

        byId('btn-add-location').addEventListener('click', function () {
            var value = byId('locationNew').value;
            addListValues('Location', [value]);
            byId('locationNew').value = '';
        });
        byId('btn-add-locations-bulk').addEventListener('click', function () {
            addListValues('Location', splitValues(byId('locationBulk').value));
            byId('locationBulk').value = '';
        });
        byId('btn-add-description').addEventListener('click', function () {
            var value = byId('descriptionNew').value;
            addListValues('Error Description', [value]);
            byId('descriptionNew').value = '';
        });
        byId('btn-add-descriptions-bulk').addEventListener('click', function () {
            addListValues('Error Description', splitValues(byId('descriptionBulk').value));
            byId('descriptionBulk').value = '';
        });

        ['locationSearch', 'descriptionSearch'].forEach(function (id) {
            byId(id).addEventListener('input', function () {
                if (id === 'locationSearch') locationLimit = 100;
                else descriptionLimit = 100;
                renderLists();
            });
        });
        byId('btn-locations-more').addEventListener('click', function () {
            locationLimit += 100;
            renderList('Location');
        });
        byId('btn-descriptions-more').addEventListener('click', function () {
            descriptionLimit += 100;
            renderList('Error Description');
        });

        byId('locationList').addEventListener('click', function (event) {
            var button = event.target.closest('[data-list-delete]');
            if (!button) return;
            deleteListValue(button.getAttribute('data-list-type'), decodeURIComponent(button.getAttribute('data-list-delete')));
        });
        byId('descriptionList').addEventListener('click', function (event) {
            var button = event.target.closest('[data-list-delete]');
            if (!button) return;
            deleteListValue(button.getAttribute('data-list-type'), decodeURIComponent(button.getAttribute('data-list-delete')));
        });

        var tabs = document.querySelectorAll('.tab');
        for (var i = 0; i < tabs.length; i++) {
            tabs[i].addEventListener('click', function () {
                var name = this.getAttribute('data-tab');
                setTab(name);
                if (name === 'access') loadCheckerAccess();
            });
        }

        byId('btn-save-checker-code').addEventListener('click', function () {
            saveCheckerCode(byId('checkerCodeInput').value);
        });
        byId('btn-disable-checker-code').addEventListener('click', function () {
            if (!window.confirm('Turn off checker access? Anyone with the form link will be able to submit again.')) return;
            byId('checkerCodeInput').value = '';
            saveCheckerCode('');
        });
        byId('btn-refresh-checker-code').addEventListener('click', loadCheckerAccess);

        byId('btn-record-close').addEventListener('click', closeRecord);
        byId('recordModal').addEventListener('click', function (event) {
            if (event.target === byId('recordModal')) closeRecord();
        });
        byId('recordBody').addEventListener('click', function (event) {
            var button = event.target.closest('[data-print-record]');
            if (button) printRecord(button.getAttribute('data-print-record'));
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && !byId('recordModal').classList.contains('hidden')) closeRecord();
        });
        updateSortHeaders();
    }

    function init() {
        bindEvents();
        var shared = readSharedPassword();
        if (shared) {
            byId('password').value = shared;
            loadAll();
        } else if (!ER.configOk()) {
            setLoginStatus('The backend URL is not set. Open config.js and paste the Apps Script /exec URL.');
        } else {
            setLoginStatus('Enter the admin password.');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
