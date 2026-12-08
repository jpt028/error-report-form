(function () {
    var byId = ER.byId;
    var staffLinkId = getQueryParam('sid');
    var lookupTimer = null;
    var lookupSeq = 0;
    var staffFound = false;
    var photos = [];
    var photoBusy = false;
    var replaceIndex = -1;
    var submittedPhotoCount = 0;
    var submitSucceeded = false;
    var MAX_PHOTOS = 8;
    var MAX_SOURCE_BYTES = 25 * 1024 * 1024;
    var submitting = false;
    var combos = {};
    var destinations = [];
    var destinationDefault = 'drive';
    var DESTINATION_KEY = 'errorReportDestination';
    var checker = null;
    var checkerCode = '';
    var checkerRequired = false;
    var checkerBusy = false;
    var CHECKER_KEY = 'errorReportChecker';

    function getQueryParam(name) {
        var match = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search || '');
        return match ? decodeURIComponent(match[1].replace(/\+/g, ' ')) : '';
    }

    function valueOf(id) {
        var field = byId(id);
        return field ? String(field.value || '').trim() : '';
    }

    function setMessage(text, kind) {
        var box = byId('message');
        box.textContent = text || '';
        box.className = 'message' + (text ? '' : ' hidden') + (kind ? ' ' + kind : '');
    }

    function setStaffBadge(text, kind) {
        var badge = byId('staffBadge');
        badge.textContent = text;
        badge.className = 'pill' + (kind ? ' ' + kind : '');
    }

    function setListBadge(text, kind) {
        var badge = byId('listBadge');
        badge.textContent = text;
        badge.className = 'pill subtle' + (kind ? ' ' + kind : '');
    }

    function readListsCache() {
        try {
            var raw = localStorage.getItem('errorReportLists');
            if (!raw) return null;
            var data = JSON.parse(raw);
            if (!data || !data.locations || !data.descriptions) return null;
            return data;
        } catch (err) {
            return null;
        }
    }

    function saveListsCache(data) {
        try {
            localStorage.setItem('errorReportLists', JSON.stringify({
                locations: data.locations || [],
                descriptions: data.descriptions || []
            }));
        } catch (err) {}
    }

    function applyLists(data) {
        data = data || {};
        var locations = data.locations || [];
        var descriptions = data.descriptions || [];
        combos.location.setValues(locations);
        combos.error.setValues(descriptions);
        setListBadge(locations.length + ' locations \u00b7 ' + descriptions.length + ' descriptions');
        if (!locations.length && !descriptions.length) {
            setMessage('No dropdown options have been added yet. Ask the admin to add locations and error descriptions.', 'warn');
        }
    }

    function loadLists() {
        ER.jsonpGet({ action: 'lists' }, function (data) {
            if (data && data.ok) {
                applyLists(data);
                saveListsCache(data);
            } else {
                var cached = readListsCache();
                if (cached) {
                    applyLists(cached);
                    setListBadge('Using last saved lists');
                } else {
                    setListBadge('Lists unavailable', 'danger');
                    setMessage('Could not load the location and error lists. Please check your connection.', 'error');
                }
            }
        }, function () {
            var cached = readListsCache();
            if (cached) {
                applyLists(cached);
                setListBadge('Using last saved lists');
            } else {
                setListBadge('Lists unavailable', 'danger');
                setMessage('Could not load the location and error lists. Please check your connection.', 'error');
            }
        });
    }

    function destinationExists(id) {
        for (var i = 0; i < destinations.length; i++) {
            if (destinations[i].id === id) return destinations[i];
        }
        return null;
    }

    function destinationLabel(id) {
        var item = destinationExists(id);
        return item ? item.label : (id || 'the selected destination');
    }

    function setDestinationBadge(text, kind) {
        var badge = byId('destinationBadge');
        badge.textContent = text;
        badge.className = 'pill subtle' + (kind ? ' ' + kind : '');
    }

    function readDestinationChoice() {
        try { return localStorage.getItem(DESTINATION_KEY) || ''; } catch (err) { return ''; }
    }

    function saveDestinationChoice(value) {
        try {
            if (value) localStorage.setItem(DESTINATION_KEY, value);
            else localStorage.removeItem(DESTINATION_KEY);
        } catch (err) {}
    }

    function selectedDestination() {
        return valueOf('f-destination') || destinationDefault || 'drive';
    }

    function updateDestinationHint() {
        var item = destinationExists(selectedDestination());
        byId('destinationHint').textContent = item
            ? item.description
            : 'The report is always saved for the admin.';
    }

    function renderDestinations() {
        var select = byId('f-destination');
        var saved = readDestinationChoice();
        var savedItem = destinationExists(saved);
        var defaultItem = destinationExists(destinationDefault);
        var wanted = savedItem && savedItem.configured
            ? saved
            : (defaultItem && defaultItem.configured ? destinationDefault : '');
        var html = '';
        var available = 0;
        var firstEnabled = '';
        for (var i = 0; i < destinations.length; i++) {
            var item = destinations[i];
            if (!item.configured) {
                html += '<option value="' + ER.escapeHtml(item.id) + '" disabled>' +
                    ER.escapeHtml(item.label) + ' (not configured)</option>';
                continue;
            }
            html += '<option value="' + ER.escapeHtml(item.id) + '">' + ER.escapeHtml(item.label) + '</option>';
            available++;
            if (!firstEnabled) firstEnabled = item.id;
        }
        if (!html) {
            html = '<option value="drive">Staff Forms Drive (default)</option>';
            available = 1;
            firstEnabled = 'drive';
        }
        select.innerHTML = html;
        select.value = wanted || firstEnabled;
        select.disabled = false;
        updateDestinationHint();
        setDestinationBadge(
            available === 1 ? '1 destination' : available + ' destinations',
            available ? 'ok' : 'warn'
        );
    }

    function useDestinationFallback() {
        destinations = [{
            id: 'drive',
            label: 'Admin list only (default)',
            description: 'Saved in the admin sheet, with photos in the Drive folder.',
            implemented: true,
            configured: true
        }];
        destinationDefault = 'drive';
        renderDestinations();
    }

    function loadDestinations() {
        ER.jsonpGet({ action: 'destinations' }, function (data) {
            if (!data || !data.ok || !data.destinations) {
                useDestinationFallback();
                return;
            }
            destinations = data.destinations.filter(function (item) {
                return item && item.implemented;
            });
            destinationDefault = data.defaultDestination || 'drive';
            renderDestinations();
        }, useDestinationFallback);
    }

    function setCheckerStatus(text, kind) {
        var status = byId('checkerStatus');
        status.textContent = text || '';
        status.className = 'hint' + (kind ? ' ' + kind : '');
    }

    function setCheckerBadge(text, kind) {
        var badge = byId('checkerBadge');
        badge.textContent = text;
        badge.className = 'pill ' + (kind === 'ok' ? 'ok' : 'subtle');
    }

    function readCheckerSession() {
        try {
            return JSON.parse(sessionStorage.getItem(CHECKER_KEY) || 'null');
        } catch (err) {
            return null;
        }
    }

    function saveCheckerSession(entry) {
        try {
            sessionStorage.setItem(CHECKER_KEY, JSON.stringify({
                staffNo: entry.staffNo,
                name: entry.name,
                shift: entry.shift,
                code: checkerCode
            }));
        } catch (err) {}
    }

    function clearCheckerSession() {
        try { sessionStorage.removeItem(CHECKER_KEY); } catch (err) {}
    }

    function setCheckerBusy(value) {
        checkerBusy = value;
        var button = byId('btn-checker-unlock');
        button.disabled = value;
        button.textContent = value ? 'Checking...' : 'Unlock form';
    }

    function showCheckerGate(message) {
        byId('checkerPanel').classList.remove('hidden');
        byId('checkerBanner').classList.add('hidden');
        byId('reportForm').classList.add('hidden');
        setCheckerBadge('Locked');
        if (message) setCheckerStatus(message, 'error');
    }

    function applyChecker(entry, code) {
        checker = entry;
        checkerCode = code || '';
        byId('checkerPanel').classList.add('hidden');
        byId('checkerBanner').classList.remove('hidden');
        byId('checkerName').textContent = entry.name || 'Checker';
        byId('checkerStaff').textContent = entry.staffNo || '';
        byId('reportForm').classList.remove('hidden');
        byId('f-checker-staff').value = entry.staffNo || '';
        byId('f-checker-code').value = '';
        setCheckerBadge('Unlocked', 'ok');
        setCheckerStatus('');
        saveCheckerSession(entry);
        if (!byId('f-timestamp').value) byId('f-timestamp').value = ER.nowStamp();
        if (!byId('f-receipt-date').value) byId('f-receipt-date').value = ER.todayValue();
        var first = byId('f-staff-no');
        if (first && first.focus) {
            try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); }
        }
    }

    function lockChecker(message) {
        checker = null;
        checkerCode = '';
        clearCheckerSession();
        byId('f-checker-code').value = '';
        showCheckerGate(message);
        var field = byId('f-checker-staff');
        if (field && field.focus) {
            try { field.focus({ preventScroll: true }); } catch (err) { field.focus(); }
        }
    }

    function verifyChecker(staffNo, code, silent) {
        if (checkerBusy) return;
        if (!staffNo) {
            setCheckerStatus('Enter your staff number.', 'error');
            return;
        }
        setCheckerBusy(true);
        if (!silent) setCheckerStatus('Checking your staff number...');
        ER.jsonpGet({ action: 'checkerLogin', staff: staffNo, code: code || '' }, function (data) {
            setCheckerBusy(false);
            if (data && data.ok && data.checker) {
                applyChecker(data.checker, code || '');
                return;
            }
            lockChecker(data && data.error
                ? data.error
                : 'This staff number could not be verified. Ask the admin to check the roster.');
        }, function () {
            setCheckerBusy(false);
            setCheckerStatus('Could not reach the server. Check your connection and try again.', 'error');
        });
    }

    function submitCheckerGate() {
        var staffNo = valueOf('f-checker-staff');
        var code = byId('f-checker-code').value.trim();
        if (!staffNo) {
            setCheckerStatus('Enter your staff number.', 'error');
            byId('f-checker-staff').focus();
            return;
        }
        if (checkerRequired && !code) {
            setCheckerStatus('Enter the access code from the admin.', 'error');
            byId('f-checker-code').focus();
            return;
        }
        verifyChecker(staffNo, code, false);
    }

    function loadCheckerSettings() {
        ER.jsonpGet({ action: 'checkerSettings' }, function (data) {
            if (!data || !data.ok || typeof data.required !== 'boolean') {
                setCheckerStatus('This form needs the updated backend. Ask the admin to deploy it.', 'error');
                return;
            }
            checkerRequired = !!data.required;
            byId('checkerCodeField').classList.toggle('hidden', !checkerRequired);
            setCheckerStatus(checkerRequired
                ? 'Enter your staff number and the access code from the admin.'
                : 'Enter your staff number to continue.');
            var session = readCheckerSession();
            if (session && session.staffNo) {
                byId('f-checker-staff').value = session.staffNo;
                verifyChecker(session.staffNo, session.code || '', true);
            }
        }, function () {
            setCheckerStatus('Could not reach the server. Check your connection and reload.', 'error');
        });
    }

    function ensureChecker(callback) {
        if (!checker) {
            showCheckerGate('Enter your staff number to unlock the form.');
            callback(false);
            return;
        }
        if (!checkerRequired) {
            callback(true);
            return;
        }
        ER.jsonpGet({
            action: 'checkerLogin',
            staff: checker.staffNo,
            code: checkerCode
        }, function (data) {
            if (data && data.ok && data.checker) {
                checker = data.checker;
                saveCheckerSession(data.checker);
                callback(true);
                return;
            }
            lockChecker(data && data.error
                ? data.error
                : 'Your checker access has expired. Unlock the form again.');
            callback(false);
        }, function () {
            callback(true);
        });
    }

    function createCombo(config) {
        var root = byId(config.root);
        var input = byId(config.input);
        var hidden = byId(config.hidden);
        var list = byId(config.list);
        var values = [];
        var matches = [];
        var active = -1;

        function filteredValues() {
            var query = String(input.value || '').trim().toLowerCase();
            if (!query) return values.slice();
            var starts = [];
            var contains = [];
            for (var i = 0; i < values.length; i++) {
                var text = String(values[i] || '');
                var lower = text.toLowerCase();
                if (lower.indexOf(query) === 0) starts.push(text);
                else if (lower.indexOf(query) > -1) contains.push(text);
            }
            return starts.concat(contains);
        }

        function render() {
            matches = filteredValues();
            var shown = matches.slice(0, 80);
            var html = '';
            if (!shown.length) {
                html = '<div class="combo-empty">' + (values.length
                    ? 'No match. Try a different word.'
                    : 'No options have been added yet. Ask the admin.') + '</div>';
            } else {
                for (var i = 0; i < shown.length; i++) {
                    html += '<button type="button" class="combo-option" role="option" data-index="' + i + '" data-value="' + ER.escapeHtml(shown[i]) + '">' + ER.escapeHtml(shown[i]) + '</button>';
                }
                if (matches.length > shown.length) {
                    html += '<div class="combo-empty">Keep typing to narrow the list (' + matches.length + ' matches).</div>';
                }
            }
            list.innerHTML = html;
            active = -1;
            input.setAttribute('aria-expanded', 'true');
        }

        function open() {
            render();
            list.classList.remove('hidden');
            root.classList.add('open');
        }

        function close() {
            list.classList.add('hidden');
            root.classList.remove('open');
            input.setAttribute('aria-expanded', 'false');
            active = -1;
        }

        function choose(value) {
            input.value = value;
            hidden.value = value;
            input.classList.remove('invalid');
            close();
        }

        function syncTypedValue() {
            var typed = String(input.value || '').trim();
            var exact = '';
            for (var i = 0; i < values.length; i++) {
                if (String(values[i]).toLowerCase() === typed.toLowerCase()) {
                    exact = values[i];
                    break;
                }
            }
            hidden.value = exact;
        }

        function moveActive(direction) {
            if (list.classList.contains('hidden')) open();
            var options = list.querySelectorAll('.combo-option');
            if (!options.length) return;
            active += direction;
            if (active < 0) active = options.length - 1;
            if (active >= options.length) active = 0;
            for (var i = 0; i < options.length; i++) {
                options[i].classList.toggle('active', i === active);
            }
            var current = options[active];
            if (current && current.scrollIntoView) current.scrollIntoView({ block: 'nearest' });
        }

        input.addEventListener('focus', open);
        input.addEventListener('click', open);
        input.addEventListener('input', function () {
            syncTypedValue();
            open();
        });
        input.addEventListener('keydown', function (event) {
            if (event.key === 'ArrowDown') {
                event.preventDefault();
                moveActive(1);
            } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                moveActive(-1);
            } else if (event.key === 'Enter') {
                var options = list.querySelectorAll('.combo-option');
                if (!list.classList.contains('hidden') && active >= 0 && options[active]) {
                    event.preventDefault();
                    choose(options[active].getAttribute('data-value'));
                }
            } else if (event.key === 'Escape') {
                close();
            }
        });
        input.addEventListener('blur', function () {
            setTimeout(function () {
                if (!root.contains(document.activeElement)) {
                    syncTypedValue();
                    close();
                }
            }, 120);
        });
        root.querySelector('.combo-row').addEventListener('click', function (event) {
            if (event.target !== input) {
                input.focus();
                open();
            }
        });
        list.addEventListener('mousedown', function (event) {
            event.preventDefault();
        });
        list.addEventListener('click', function (event) {
            var option = event.target.closest('.combo-option');
            if (!option) return;
            choose(option.getAttribute('data-value'));
        });
        document.addEventListener('click', function (event) {
            if (!root.contains(event.target)) close();
        });

        return {
            setValues: function (next) {
                values = (next || []).slice();
                hidden.value = '';
                input.value = '';
                close();
            },
            getValue: function () {
                return hidden.value;
            },
            clear: function () {
                input.value = '';
                hidden.value = '';
                input.classList.remove('invalid');
                close();
            },
            hasValue: function () {
                return !!hidden.value;
            },
            focus: function () {
                input.focus();
            }
        };
    }

    function clearStaffFields() {
        byId('f-name').value = '';
        byId('f-shift').value = '';
        byId('f-name').readOnly = false;
        byId('f-shift').readOnly = false;
    }

    function markStaffFound(found) {
        staffFound = !!found;
        byId('f-name').readOnly = staffFound;
        byId('f-shift').readOnly = staffFound;
    }

    function applyStaff(data) {
        byId('f-staff-no').value = data.staffNo || '';
        byId('f-name').value = data.name || '';
        byId('f-shift').value = data.shift || '';
        markStaffFound(true);
        setStaffBadge('Staff found', 'ok');
        byId('staffHint').textContent = data.name && data.shift
            ? 'Name and shift loaded from the roster.'
            : 'The roster entry is missing a name or shift. Please type the missing details.';
        if (!data.name || !data.shift) {
            markStaffFound(false);
        }
    }

    function lookupStaff(staffNo, linkId) {
        var seq = ++lookupSeq;
        ER.jsonpGet({ action: 'lookup', staff: staffNo || '', id: linkId || '' }, function (data) {
            if (seq !== lookupSeq) return;
            if (data && data.ok) {
                applyStaff(data);
                return;
            }
            if (linkId) {
                setStaffBadge('Invalid link', 'danger');
                setMessage((data && data.error) || 'This personal link is not valid. Please contact the admin.', 'error');
                return;
            }
            markStaffFound(false);
            setStaffBadge('Not in roster', 'warn');
            byId('staffHint').textContent = 'This staff number is not in the roster. You can type the name and shift manually.';
        }, function () {
            if (seq !== lookupSeq) return;
            setStaffBadge('Lookup failed', 'danger');
            byId('staffHint').textContent = 'Could not check the roster. You can type the name and shift manually.';
        });
    }

    function scheduleLookup() {
        if (lookupTimer) clearTimeout(lookupTimer);
        var staffNo = valueOf('f-staff-no');
        if (!staffNo) {
            lookupSeq++;
            markStaffFound(false);
            clearStaffFields();
            setStaffBadge('Waiting for staff no.');
            byId('staffHint').textContent = 'The staff name and shift are filled in automatically from the roster.';
            return;
        }
        lookupTimer = setTimeout(function () {
            lookupStaff(staffNo, '');
        }, 450);
    }

    function setPhotoBusy(value) {
        photoBusy = value;
        byId('photoStatus').classList.toggle('busy', value);
    }

    function updatePhotoStatus() {
        if (photoBusy) {
            byId('photoStatus').textContent = 'Preparing photo...';
            return;
        }
        if (!photos.length) {
            byId('photoStatus').textContent = 'No photos attached.';
            return;
        }
        var total = 0;
        for (var i = 0; i < photos.length; i++) total += photos[i].bytes || 0;
        byId('photoStatus').textContent = photos.length +
            (photos.length === 1 ? ' photo attached' : ' photos attached') +
            ' (about ' + Math.max(1, Math.round(total / 1024)) + ' KB). ' +
            'The first photo is used as the main evidence.';
    }

    function renderPhotos() {
        var gallery = byId('photo-gallery');
        var html = '';
        for (var i = 0; i < photos.length; i++) {
            var photo = photos[i];
            html += '<figure class="photo-item">' +
                '<img src="' + photo.url + '" alt="Photo ' + (i + 1) + '">' +
                '<figcaption>' +
                '<span class="photo-index">' + (i + 1) + '</span>' +
                '<button type="button" class="mini" data-photo-action="replace" data-index="' + i + '">Replace</button>' +
                '<button type="button" class="mini danger" data-photo-action="remove" data-index="' + i + '">Remove</button>' +
                '</figcaption>' +
                '</figure>';
        }
        gallery.innerHTML = html;
        gallery.classList.toggle('hidden', !photos.length);
        byId('btn-clear-photos').hidden = !photos.length;
        updatePhotoStatus();
    }

    function resetPhotos() {
        photos = [];
        replaceIndex = -1;
        photoBusy = false;
        byId('f-camera').value = '';
        byId('f-gallery').value = '';
        byId('f-replace').value = '';
        byId('photo-gallery').innerHTML = '';
        renderPhotos();
    }

    function photoEntry(file, dataUrl) {
        var parts = ER.dataUrlParts(dataUrl);
        return {
            url: dataUrl,
            data: parts.data,
            type: parts.type || 'image/jpeg',
            name: 'error-report-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6) + '.jpg',
            bytes: Math.round(parts.data.length * 0.75)
        };
    }

    function handlePhotoFiles(fileList, replaceAt) {
        var list = Array.prototype.slice.call(fileList || []);
        if (!list.length) return;
        if (replaceAt >= 0) list = list.slice(0, 1);

        var room = MAX_PHOTOS - photos.length + (replaceAt >= 0 ? 1 : 0);
        if (room <= 0) {
            setMessage('You can attach up to ' + MAX_PHOTOS + ' photos. Remove one first.', 'error');
            return;
        }
        if (list.length > room) {
            setMessage('Only ' + room + ' more photo(s) can be added.', 'error');
            list = list.slice(0, room);
        }

        setPhotoBusy(true);
        updatePhotoStatus();
        var index = 0;

        function next() {
            if (index >= list.length) {
                setPhotoBusy(false);
                renderPhotos();
                return;
            }
            var file = list[index++];
            if (!file || !/^image\//.test(String(file.type || ''))) {
                setMessage('Please choose an image file.', 'error');
                next();
                return;
            }
            if (file.size > MAX_SOURCE_BYTES) {
                setMessage('That photo is too large. Please choose one under 25 MB.', 'error');
                next();
                return;
            }
            ER.compressImage(file, function (error, dataUrl) {
                if (error) {
                    setMessage(error, 'error');
                    next();
                    return;
                }
                var entry = photoEntry(file, dataUrl);
                if (replaceAt >= 0 && photos[replaceAt]) {
                    photos[replaceAt] = entry;
                } else if (photos.length < MAX_PHOTOS) {
                    photos.push(entry);
                }
                setMessage('');
                next();
            });
        }

        next();
    }

    function handleGalleryClick(event) {
        var button = event.target.closest('[data-photo-action]');
        if (!button) return;
        var index = parseInt(button.getAttribute('data-index'), 10);
        var action = button.getAttribute('data-photo-action');
        if (action === 'remove') {
            if (index >= 0 && index < photos.length) {
                photos.splice(index, 1);
                renderPhotos();
                setMessage('');
            }
            return;
        }
        if (action === 'replace' && index >= 0 && index < photos.length) {
            replaceIndex = index;
            byId('f-replace').value = '';
            byId('f-replace').click();
        }
    }

    function scrollToElement(element) {
        if (!element || !element.scrollIntoView) return;
        try {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch (err) {
            element.scrollIntoView();
        }
    }

    function showError(message, target) {
        byId('errorMessage').textContent = message;
        byId('errorOverlay').classList.remove('hidden');
        setMessage(message, 'error');
        if (target) {
            var element = byId(target);
            if (element && element.focus) {
                try { element.focus({ preventScroll: true }); } catch (err) { element.focus(); }
            }
            scrollToElement(element);
        }
    }

    function validateForm() {
        if (!valueOf('f-receipt-date')) return { message: 'Please select the receipt date.', target: 'f-receipt-date' };
        if (!valueOf('f-staff-no')) return { message: 'Please enter the staff number.', target: 'f-staff-no' };
        if (!valueOf('f-name')) return { message: 'Please enter or load the staff name.', target: 'f-name' };
        if (!valueOf('f-shift')) return { message: 'Please enter or load the shift.', target: 'f-shift' };
        if (!combos.location.hasValue()) {
            return { message: 'Please select a location from the list. If the list is empty, ask the admin to add locations.', target: 'f-location' };
        }
        if (!valueOf('f-receipt-ref')) return { message: 'Please enter the receipt reference number.', target: 'f-receipt-ref' };
        if (!combos.error.hasValue()) {
            return { message: 'Please select an error description from the list. If the list is empty, ask the admin to add descriptions.', target: 'f-error' };
        }
        if (!byId('f-destination').value) {
            return { message: 'Please choose where the report should be delivered.', target: 'f-destination' };
        }
        if (!byId('f-confirm').checked) return { message: 'Please tick the confirmation before submitting.', target: 'f-confirm' };
        return null;
    }

    function setSubmitting(value) {
        submitting = value;
        var button = byId('btn-submit');
        button.disabled = value;
        byId('f-destination').disabled = value;
        button.textContent = value ? 'Submitting...' : 'Submit Error Report';
        byId('submitHint').textContent = value
            ? 'Saving the report. Please wait...'
            : 'Submitting saves the report for admin review.';
    }

    function failSubmit(message) {
        setSubmitting(false);
        showError(message || 'The report could not be submitted. Please check your connection and try again.');
    }

    function showDestinationOutcome(data) {
        var note = byId('destinationNote');
        if (!note) return false;
        note.classList.add('hidden');
        note.classList.remove('dialog-ok');
        var status = data && data.destinationStatus ? data.destinationStatus : '';
        if (!status || status === 'archived') return false;
        var label = destinationLabel(data.destination || '');
        if (status === 'failed') {
            note.textContent = 'Saved for the admin, but delivery to ' + label + ' failed.' +
                (data.destinationError ? ' ' + data.destinationError : ' Please tell the admin.');
            note.classList.remove('hidden');
            return true;
        }
        if (status === 'partial') {
            note.textContent = 'Saved, with a warning from ' + label + '.' +
                (data.destinationError ? ' ' + data.destinationError : '');
            note.classList.remove('hidden');
            return true;
        }
        if (status === 'sent') {
            note.textContent = 'Delivered to ' + label + '.';
            note.classList.add('dialog-ok');
            note.classList.remove('hidden');
            return true;
        }
        return false;
    }

    function verifySubmission(clientId, attempt) {
        if (attempt >= 40) {
            failSubmit('The report could not be confirmed. Please check your connection and try again.');
            return;
        }
        ER.jsonpGet({ action: 'check', id: clientId }, function (data) {
            if (data && data.ok && data.found) {
                submitSucceeded = true;
                setSubmitting(false);
                byId('btn-submit').textContent = 'Submitted';
                byId('btn-submit').disabled = true;
                byId('submitHint').textContent = 'This report was submitted successfully.';
                var warning = byId('photoWarning');
                if (showDestinationOutcome(data)) {
                    warning.classList.add('hidden');
                } else if (data.image === false && submittedPhotoCount) {
                    warning.classList.remove('hidden');
                } else {
                    warning.classList.add('hidden');
                }
                byId('successOverlay').classList.remove('hidden');
                setMessage('');
                return;
            }
            setTimeout(function () {
                verifySubmission(clientId, attempt + 1);
            }, 1500);
        }, function () {
            setTimeout(function () {
                verifySubmission(clientId, attempt + 1);
            }, 1500);
        });
    }

    function submitForm(event) {
        event.preventDefault();
        if (submitting) return;
        if (photoBusy) {
            showError('Please wait for the photos to finish preparing, then submit again.', 'photoStatus');
            return;
        }
        var problem = validateForm();
        if (problem) {
            showError(problem.message, problem.target);
            return;
        }
        var images = photos.map(function (photo) {
            return { data: photo.data, type: photo.type, name: photo.name };
        });
        var first = images[0] || { data: '', type: 'image/jpeg', name: '' };
        var clientId = 'er-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
        setMessage('Checking checker access...');
        ensureChecker(function (allowed) {
            if (!allowed) return;
            submittedPhotoCount = images.length;
            submitSucceeded = false;
            setSubmitting(true);
            setMessage('Submitting the error report...');
            ER.postPayload({
                action: 'submit',
                clientId: clientId,
                linkId: staffLinkId,
                receiptDate: valueOf('f-receipt-date'),
                staffNo: valueOf('f-staff-no'),
                name: valueOf('f-name'),
                shift: valueOf('f-shift'),
                location: combos.location.getValue(),
                receiptRef: valueOf('f-receipt-ref'),
                uin: valueOf('f-uin'),
                errorDescription: combos.error.getValue(),
                remarks: valueOf('f-remarks'),
                destination: selectedDestination(),
                checkerStaffNo: checker ? checker.staffNo : '',
                checkerCode: checkerCode,
                images: images,
                imageData: first.data,
                imageType: first.type,
                imageName: first.name
            }, function (ok) {
                if (!ok) {
                    failSubmit('Could not submit. Please check your internet connection and try again.');
                    return;
                }
                setMessage('Checking that the report was saved...');
                verifySubmission(clientId, 0);
            });
        });
    }

    function resetForm() {
        var simpleFields = ['f-staff-no', 'f-name', 'f-shift', 'f-receipt-ref', 'f-uin', 'f-remarks'];
        for (var i = 0; i < simpleFields.length; i++) {
            byId(simpleFields[i]).value = '';
        }
        byId('f-timestamp').value = ER.nowStamp();
        byId('f-receipt-date').value = ER.todayValue();
        byId('f-confirm').checked = false;
        combos.location.clear();
        combos.error.clear();
        autoGrow(byId('f-remarks'));

        var invalid = byId('reportForm').querySelectorAll('.invalid');
        for (var j = 0; j < invalid.length; j++) invalid[j].classList.remove('invalid');

        resetPhotos();
        byId('photoWarning').classList.add('hidden');
        byId('destinationNote').classList.add('hidden');
        byId('destinationNote').classList.remove('dialog-ok');
        setMessage('');
        setSubmitting(false);
        setStaffBadge('Waiting for staff no.');
        byId('staffHint').textContent = 'The staff name and shift are filled in automatically from the roster.';

        if (staffLinkId) {
            byId('f-staff-no').readOnly = true;
            lookupStaff('', staffLinkId);
        } else {
            clearStaffFields();
            markStaffFound(false);
            byId('f-staff-no').readOnly = false;
        }

        var first = byId('f-staff-no');
        if (first && first.focus) {
            try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); }
        }
    }

    function autoGrow(field) {
        field.style.height = 'auto';
        field.style.height = (field.scrollHeight + 2) + 'px';
    }

    function init() {
        combos.location = createCombo({ root: 'location-combo', input: 'f-location', hidden: 'f-location-value', list: 'location-options' });
        combos.error = createCombo({ root: 'error-combo', input: 'f-error', hidden: 'f-error-value', list: 'error-options' });

        byId('f-timestamp').value = ER.nowStamp();
        byId('f-receipt-date').value = ER.todayValue();

        byId('f-staff-no').addEventListener('input', function () {
            if (staffLinkId) return;
            scheduleLookup();
        });
        byId('f-staff-no').addEventListener('change', function () {
            if (staffLinkId) return;
            if (lookupTimer) clearTimeout(lookupTimer);
            var staffNo = valueOf('f-staff-no');
            if (staffNo) lookupStaff(staffNo, '');
        });

        byId('f-camera').addEventListener('change', function () {
            handlePhotoFiles(this.files, -1);
            this.value = '';
        });
        byId('f-gallery').addEventListener('change', function () {
            handlePhotoFiles(this.files, -1);
            this.value = '';
        });
        byId('f-replace').addEventListener('change', function () {
            var target = replaceIndex;
            replaceIndex = -1;
            handlePhotoFiles(this.files, target);
            this.value = '';
        });
        byId('photo-gallery').addEventListener('click', handleGalleryClick);
        byId('btn-clear-photos').addEventListener('click', function () {
            resetPhotos();
            setMessage('');
        });

        byId('f-remarks').addEventListener('input', function () {
            autoGrow(this);
        });
        autoGrow(byId('f-remarks'));

        byId('reportForm').addEventListener('submit', submitForm);
        byId('btn-success-ok').addEventListener('click', function () {
            byId('successOverlay').classList.add('hidden');
            if (submitSucceeded) {
                submitSucceeded = false;
                resetForm();
            }
        });
        byId('btn-error-ok').addEventListener('click', function () {
            byId('errorOverlay').classList.add('hidden');
        });

        byId('f-destination').addEventListener('change', function () {
            saveDestinationChoice(this.value);
            updateDestinationHint();
            setMessage('');
        });

        byId('btn-checker-unlock').addEventListener('click', submitCheckerGate);
        byId('btn-checker-lock').addEventListener('click', function () {
            lockChecker('');
        });
        byId('f-checker-staff').addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                submitCheckerGate();
            }
        });
        byId('f-checker-code').addEventListener('keydown', function (event) {
            if (event.key === 'Enter') {
                event.preventDefault();
                submitCheckerGate();
            }
        });

        loadCheckerSettings();
        loadLists();
        loadDestinations();

        if (staffLinkId) {
            byId('f-staff-no').readOnly = true;
            byId('staffHint').textContent = 'Loading your staff details from the personal link...';
            lookupStaff('', staffLinkId);
        } else if (!ER.configOk()) {
            setMessage('This form is not connected yet. Set the Apps Script URL in config.js.', 'warn');
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
