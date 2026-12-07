(function () {
    var byId = ER.byId;
    var staffLinkId = getQueryParam('sid');
    var lookupTimer = null;
    var lookupSeq = 0;
    var staffFound = false;
    var photoData = '';
    var photoType = 'image/jpeg';
    var submitting = false;
    var combos = {};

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

    function resetPhoto() {
        photoData = '';
        photoType = 'image/jpeg';
        byId('photo-image').removeAttribute('src');
        byId('photo-preview').classList.add('hidden');
        byId('btn-remove-photo').hidden = true;
        byId('photoStatus').textContent = 'No photo attached.';
        byId('f-camera').value = '';
        byId('f-gallery').value = '';
    }

    function handlePhoto(input) {
        var file = input.files && input.files[0];
        if (!file) return;
        byId('photoStatus').textContent = 'Preparing photo...';
        ER.compressImage(file, function (error, dataUrl, width, height) {
            if (error) {
                resetPhoto();
                setMessage(error, 'error');
                return;
            }
            var parts = ER.dataUrlParts(dataUrl);
            photoData = parts.data;
            photoType = parts.type || 'image/jpeg';
            byId('photo-image').src = dataUrl;
            byId('photo-preview').classList.remove('hidden');
            byId('btn-remove-photo').hidden = false;
            byId('photoStatus').textContent = 'Photo attached (' + width + ' \u00d7 ' + height + ' px, about ' + Math.round((photoData.length * 0.75) / 1024) + ' KB).';
            setMessage('');
        });
        input.value = '';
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
        if (!byId('f-confirm').checked) return { message: 'Please tick the confirmation before submitting.', target: 'f-confirm' };
        return null;
    }

    function setSubmitting(value) {
        submitting = value;
        var button = byId('btn-submit');
        button.disabled = value;
        button.textContent = value ? 'Submitting...' : 'Submit Error Report';
        byId('submitHint').textContent = value
            ? 'Saving the report. Please wait...'
            : 'Submitting saves the report for admin review.';
    }

    function failSubmit(message) {
        setSubmitting(false);
        showError(message || 'The report could not be submitted. Please check your connection and try again.');
    }

    function verifySubmission(clientId, attempt) {
        if (attempt >= 20) {
            failSubmit('The report could not be confirmed. Please check your connection and try again.');
            return;
        }
        ER.jsonpGet({ action: 'check', id: clientId }, function (data) {
            if (data && data.ok && data.found) {
                setSubmitting(false);
                byId('btn-submit').textContent = 'Submitted';
                byId('btn-submit').disabled = true;
                byId('submitHint').textContent = 'This report was submitted successfully.';
                var warning = byId('photoWarning');
                if (data.image === false && photoData) warning.classList.remove('hidden');
                else warning.classList.add('hidden');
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
        var problem = validateForm();
        if (problem) {
            showError(problem.message, problem.target);
            return;
        }
        var parts = ER.dataUrlParts(photoData ? 'data:' + photoType + ';base64,' + photoData : '');
        var clientId = 'er-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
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
            imageData: parts.data,
            imageType: parts.type,
            imageName: 'error-report-' + Date.now() + '.jpg'
        }, function (ok) {
            if (!ok) {
                failSubmit('Could not submit. Please check your internet connection and try again.');
                return;
            }
            setMessage('Checking that the report was saved...');
            verifySubmission(clientId, 0);
        });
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
            handlePhoto(this);
        });
        byId('f-gallery').addEventListener('change', function () {
            handlePhoto(this);
        });
        byId('btn-remove-photo').addEventListener('click', function () {
            resetPhoto();
            setMessage('');
        });

        byId('f-remarks').addEventListener('input', function () {
            autoGrow(this);
        });
        autoGrow(byId('f-remarks'));

        byId('reportForm').addEventListener('submit', submitForm);
        byId('btn-success-ok').addEventListener('click', function () {
            byId('successOverlay').classList.add('hidden');
        });
        byId('btn-error-ok').addEventListener('click', function () {
            byId('errorOverlay').classList.add('hidden');
        });

        loadLists();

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
