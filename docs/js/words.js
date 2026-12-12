(() => {

    const input = document.querySelector('#words-input');
    const parseButton = document.querySelector('#words-parse');
    const source = document.querySelector('#words-source');
    const workspace = document.querySelector('#words-workspace');
    const output = document.querySelector('#words-output');

    if (!input || !parseButton || !source || !workspace || !output) return;

    const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
    const colors = [
        '#e95b57', '#e4b62e', '#48a96a', '#35a9a0',
        '#518edc', '#a66bd4', '#e35cb2', '#d47b3e',
        '#82a94c', '#4c9bbd', '#bd6b88', '#8d83d5'
    ];
    const workspaceColor = '#bdbdbd';

    let nextId = 1;
    let activeDrag = null;
    let colorDeck = [];
    let colorDeckIndex = 0;

    function classify(value) {
        if (/^\d+$/u.test(value)) return 'number';
        const firstCharacter = value[0];
        return /^\p{Lu}$/u.test(firstCharacter) ? 'uppercase' : 'lowercase';
    }

    function sortValues(rawValue) {
        const values = rawValue.split(/[-–—]/u).map(value => value.trim()).filter(Boolean);
        const groupOrder = { lowercase: 0, uppercase: 1, number: 2 };
        const entries = values.map((value, index) => ({ value, index, group: classify(value) }));

        entries.sort((first, second) => {
            const groupDifference = groupOrder[first.group] - groupOrder[second.group];
            if (groupDifference) return groupDifference;
            if (first.group === 'number') {
                const a = BigInt(first.value);
                const b = BigInt(second.value);
                return a < b ? -1 : a > b ? 1 : first.index - second.index;
            }
            return collator.compare(first.value, second.value) || first.index - second.index;
        });

        let lower = 0;
        let upper = 0;
        let number = 0;
        return entries.map((entry, sortIndex) => {
            const key = entry.group === 'lowercase' ? `a${++lower}`
                : entry.group === 'uppercase' ? `b${++upper}` : `n${++number}`;
            return { id: nextId++, key, value: entry.value, sortIndex };
        });
    }

    function randomColor() {
        if (colorDeckIndex >= colorDeck.length) {
            colorDeck = [...colors];
            for (let i = colorDeck.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                [colorDeck[i], colorDeck[j]] = [colorDeck[j], colorDeck[i]];
            }
            colorDeckIndex = 0;
        }
        return colorDeck[colorDeckIndex++];
    }

    function setTokenColor(token, color) {
        token.style.setProperty('--token-background', color);
    }

    function makeToken(entry) {
        const token = document.createElement('div');
        token.className = 'word-token';
        token.textContent = `${entry.key}  ${entry.value}`;
        token.dataset.value = entry.value;
        token.dataset.key = entry.key;
        token.dataset.sortIndex = String(entry.sortIndex);
        token.dataset.id = String(entry.id);
        token.dataset.originalColor = randomColor();
        setTokenColor(token, token.dataset.originalColor);

        token.addEventListener('pointerdown', onPointerDown);
        token.addEventListener('click', () => {
            if (token.dataset.justDragged === 'true') {
                delete token.dataset.justDragged;
                return;
            }
            if (token.parentElement === workspace) selectToken(token);
        });
        return token;
    }

    function parseInput() {
        const rawValue = input.value.trim();
        if (!rawValue) return;

        let entries;
        try {
            entries = sortValues(rawValue);
        } catch (_) {
            return;
        }
        if (!entries.length) return;

        source.replaceChildren();
        workspace.replaceChildren();
        output.replaceChildren();
        colorDeck = [];
        colorDeckIndex = 0;
        workspace.style.setProperty('--workspace-token-color', workspaceColor);
        entries.forEach(entry => source.append(makeToken(entry)));
    }

    function selectToken(token) {
        const word = document.createElement('span');
        word.className = 'words-selected-word';
        word.textContent = token.dataset.value;
        word.style.setProperty('--selected-word-color', token.dataset.originalColor);
        output.append(word);
    }

    function sortSource() {
        const tokens = [...source.querySelectorAll('.word-token')]
            .sort((a, b) => Number(a.dataset.sortIndex) - Number(b.dataset.sortIndex));

        tokens.forEach(token => {
            token.classList.remove('is-dragging');
            token.style.position = '';
            token.style.left = '';
            token.style.top = '';
            token.style.zIndex = '';
            setTokenColor(token, token.dataset.originalColor);
            source.append(token);
        });
    }

    function setWorkspacePosition(token, left, top) {
        const inset = 8;
        const maxLeft = Math.max(inset, workspace.clientWidth - token.offsetWidth - inset);
        const maxTop = Math.max(inset, workspace.clientHeight - token.offsetHeight - inset);
        token.style.left = `${Math.max(inset, Math.min(left, maxLeft))}px`;
        token.style.top = `${Math.max(inset, Math.min(top, maxTop))}px`;
    }

    function moveToWorkspace(token, left, top) {
        setTokenColor(token, workspaceColor);
        token.style.position = 'absolute';
        token.style.left = '0px';
        token.style.top = '0px';
        token.style.width = '';
        token.style.height = '';
        token.style.zIndex = '';
        workspace.append(token);
        token.getBoundingClientRect();
        setWorkspacePosition(token, left, top);
    }

    function pointerPositionInWorkspace(event, drag) {
        const rect = workspace.getBoundingClientRect();
        const scaleX = rect.width / workspace.offsetWidth || 1;
        const scaleY = rect.height / workspace.offsetHeight || 1;
        const viewportLeft = event.clientX - drag.offsetX;
        const viewportTop = event.clientY - drag.offsetY;

        return {
            left: (viewportLeft - rect.left) / scaleX - workspace.clientLeft,
            top: (viewportTop - rect.top) / scaleY - workspace.clientTop
        };
    }

    function moveToSource(token) {
        setTokenColor(token, token.dataset.originalColor);
        token.style.position = '';
        token.style.left = '';
        token.style.top = '';
        token.style.zIndex = '';
        token.style.width = '';
        token.style.height = '';
        source.append(token);
        sortSource();
    }

    function isInside(rect, x, y) {
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }

    function onPointerDown(event) {
        if (event.button !== 0 || activeDrag) return;
        const token = event.currentTarget;
        const rect = token.getBoundingClientRect();
        activeDrag = {
            token,
            pointerId: event.pointerId,
            startArea: token.parentElement === workspace ? 'workspace' : 'source',
            startX: event.clientX,
            startY: event.clientY,
            offsetX: event.clientX - rect.left,
            offsetY: event.clientY - rect.top,
            originalLeft: token.style.left,
            originalTop: token.style.top,
            originalWidth: token.style.width,
            originalHeight: token.style.height,
            startRect: rect,
            moved: false
        };
        token.setPointerCapture(event.pointerId);
    }

    function onPointerMove(event) {
        if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
        const drag = activeDrag;
        if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5) return;

        if (!drag.moved) {
            drag.moved = true;
            drag.token.classList.add('is-dragging');
            drag.token.style.position = 'fixed';
            drag.token.style.width = `${drag.startRect.width}px`;
            drag.token.style.height = `${drag.startRect.height}px`;
            drag.token.style.left = `${event.clientX - drag.offsetX}px`;
            drag.token.style.top = `${event.clientY - drag.offsetY}px`;
            drag.token.style.zIndex = '1000';
        } else {
            drag.token.style.left = `${event.clientX - drag.offsetX}px`;
            drag.token.style.top = `${event.clientY - drag.offsetY}px`;
        }
        event.preventDefault();
    }

    function onPointerUp(event) {
        if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
        const drag = activeDrag;
        activeDrag = null;
        if (!drag.moved) return;

        const sourceRect = source.getBoundingClientRect();
        const workspaceRect = workspace.getBoundingClientRect();
        const droppedInWorkspace = isInside(workspaceRect, event.clientX, event.clientY);
        const droppedInSource = isInside(sourceRect, event.clientX, event.clientY);
        drag.token.classList.remove('is-dragging');
        drag.token.dataset.justDragged = 'true';

        const finalPosition = pointerPositionInWorkspace(event, drag);
        try { drag.token.releasePointerCapture(event.pointerId); } catch (_) { }

        if (droppedInWorkspace) {
            moveToWorkspace(drag.token, finalPosition.left, finalPosition.top);
        } else if (droppedInSource || drag.startArea === 'source') {
            moveToSource(drag.token);
        } else {
            moveToWorkspace(
                drag.token,
                Number.parseFloat(drag.originalLeft) || 8,
                Number.parseFloat(drag.originalTop) || 8
            );
        }
        window.setTimeout(() => { delete drag.token.dataset.justDragged; }, 0);
    }

    function onPointerCancel(event) {
        if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
        const drag = activeDrag;
        activeDrag = null;
        drag.token.classList.remove('is-dragging');
        try { drag.token.releasePointerCapture(event.pointerId); } catch (_) { }
        if (drag.startArea === 'workspace') {
            moveToWorkspace(
                drag.token,
                Number.parseFloat(drag.originalLeft) || 0,
                Number.parseFloat(drag.originalTop) || 0
            );
        } else {
            moveToSource(drag.token);
        }
    }

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    parseButton.addEventListener('click', parseInput);
    workspace.style.setProperty('--workspace-token-color', workspaceColor);
})();
