// ============================================================================
// MÓDULO DO PAINEL LOJISTA (Carregado sob demanda — Code Splitting)
// Contém: SSE de Pedidos, Som WebAudio, Paginação, CRUD Admin com UI Otimista
// e Upload/Compressão WebP para o Cloudinary.
// ============================================================================

let pendingDeleteAction = null;
let isUploadingProductImage = false;
let ordersCurrentOffset = 0;
let ordersHasMore = false;
const ORDERS_PAGE_LIMIT = 50;

function openAdminConfirmModal(title, message, onConfirmFn) {
    pendingDeleteAction = onConfirmFn;
    const titleEl = document.getElementById('admin-confirm-title');
    const msgEl = document.getElementById('admin-confirm-msg');
    const modalEl = document.getElementById('admin-confirm-modal');
    if (titleEl) titleEl.innerText = title;
    if (msgEl) msgEl.innerText = message;
    if (modalEl) modalEl.classList.remove('hidden');
}

function closeAdminConfirmModal() {
    pendingDeleteAction = null;
    const modalEl = document.getElementById('admin-confirm-modal');
    if (modalEl) modalEl.classList.add('hidden');
}

async function confirmAdminDelete() {
    const action = pendingDeleteAction;
    closeAdminConfirmModal();
    if (typeof action === 'function') {
        await action();
    }
}

function playNewOrderSound() {
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.14); // A5
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.45);
    } catch (e) {}
}

function closeOrdersStream() {
    if (ordersEventSource) {
        try {
            ordersEventSource.close();
        } catch (e) {}
        ordersEventSource = null;
    }
    isSseConnected = false;
}

function connectOrdersStream() {
    closeOrdersStream();
    if (!isAdminAuthenticated || !adminToken || typeof window.EventSource !== 'function') {
        return;
    }
    try {
        const streamUrl = `${API_BASE}/orders/stream?token=${encodeURIComponent(adminToken)}`;
        ordersEventSource = new window.EventSource(streamUrl);
        ordersEventSource.addEventListener('connected', () => {
            isSseConnected = true;
        });
        ordersEventSource.addEventListener('orders_updated', () => {
            loadAdminOrders(true);
        });
        ordersEventSource.onerror = () => {
            isSseConnected = false;
        };
    } catch (e) {
        isSseConnected = false;
    }
}

function startOrdersAutoRefresh() {
    if (ordersPollingTimer) clearInterval(ordersPollingTimer);
    if (!isAdminAuthenticated || !adminToken) return;

    connectOrdersStream();
    ordersPollingTimer = setInterval(() => {
        if (isAdminAuthenticated && adminToken && !isSseConnected) {
            loadAdminOrders(true);
        }
    }, 8000);

    window.addEventListener('storage', (e) => {
        if (e.key === 'encantos_orders' && e.newValue) {
            try {
                orders = JSON.parse(e.newValue);
                renderAdminOrdersDOM();
                updateAdminBadge();
            } catch (err) {}
        }
    });
}

async function logoutAdmin() {
    closeOrdersStream();
    if (ordersPollingTimer) {
        clearInterval(ordersPollingTimer);
        ordersPollingTimer = null;
    }
    try {
        await fetchWithTimeout(`${API_BASE}/admin/logout`, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${adminToken}` }
        }, 6000);
    } catch (e) {}
    isAdminAuthenticated = false;
    adminToken = '';
    sessionStorage.removeItem('encantos_admin_auth');
    sessionStorage.removeItem('encantos_admin_token');
    switchTab('inicio');
    showToast('Painel Bloqueado', 'Sua sessão de lojista foi encerrada com segurança.');
}

function switchAdminSubTab(sub) {
    const isOrders = sub === 'orders';
    const isProducts = sub === 'products';
    const isCake = sub === 'cake';

    document.getElementById('admin-section-orders').classList.toggle('hidden', !isOrders);
    document.getElementById('admin-section-products').classList.toggle('hidden', !isProducts);
    document.getElementById('admin-section-cake').classList.toggle('hidden', !isCake);

    const activeClass = 'px-4 py-2 rounded-xl text-xs font-bold bg-brand-900 text-gold transition';
    const inactiveClass = 'px-4 py-2 rounded-xl text-xs font-bold bg-brand-100 text-brand-800 hover:bg-brand-200 transition';

    document.getElementById('btn-admin-orders').className = isOrders ? activeClass : inactiveClass;
    document.getElementById('btn-admin-products').className = isProducts ? activeClass : inactiveClass;
    document.getElementById('btn-admin-cake').className = isCake ? activeClass : inactiveClass;

    if (isCake) {
        renderAdminCakeOptions();
    }
}

async function saveCakeOptionsStorage() {
    const nowTs = Date.now();
    localStorage.setItem('encantos_cake_updated_at', String(nowTs));
    localStorage.setItem('encantos_cake_sizes', JSON.stringify(cakeSizes));
    localStorage.setItem('encantos_cake_massas', JSON.stringify(cakeMassas));
    localStorage.setItem('encantos_cake_recheios', JSON.stringify(cakeRecheios));
    renderCakeBuilderOptions();
    renderAdminCakeOptions();

    if (isAdminAuthenticated && adminToken) {
        try {
            await fetchWithTimeout(`${API_BASE}/cake-options`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({
                    updated_at: nowTs,
                    sizes: cakeSizes,
                    massas: cakeMassas,
                    recheios: cakeRecheios
                })
            }, 10000);
        } catch (e) {}
    }
}

function renderAdminCakeOptions() {
    const sizesListEl = document.getElementById('admin-sizes-list');
    const sizesCountEl = document.getElementById('admin-sizes-count');
    const massasListEl = document.getElementById('admin-massas-list');
    const recheiosListEl = document.getElementById('admin-recheios-list');
    const massasCountEl = document.getElementById('admin-massas-count');
    const recheiosCountEl = document.getElementById('admin-recheios-count');
    if (!massasListEl || !recheiosListEl) return;

    if (sizesCountEl) sizesCountEl.innerText = cakeSizes.length;
    massasCountEl.innerText = cakeMassas.length;
    recheiosCountEl.innerText = cakeRecheios.length;

    if (sizesListEl) {
        sizesListEl.innerHTML = '';
        if (cakeSizes.length === 0) {
            sizesListEl.innerHTML = `<p class="text-xs text-brand-500 text-center py-4 col-span-3">Nenhum tamanho cadastrado.</p>`;
        } else {
            cakeSizes.forEach(item => {
                const isAvail = item.available !== false;
                const priceFormatted = (Number(item.price) || 0).toFixed(2).replace('.', ',');
                const div = document.createElement('div');
                div.className = 'bg-white p-3.5 rounded-xl border border-brand-200 flex flex-col justify-between gap-3 shadow-sm';
                div.innerHTML = `
                    <div class="space-y-1">
                        <div class="flex items-center justify-between gap-2">
                            <div class="flex items-center gap-2 min-w-0">
                                <span class="w-2 h-2 rounded-full shrink-0 ${isAvail ? 'bg-emerald-500' : 'bg-red-400'}"></span>
                                <span class="text-sm font-bold ${isAvail ? 'text-brand-900' : 'text-brand-400 line-through'} break-words">${escapeHtml(item.name)}</span>
                            </div>
                            <span class="text-sm font-bold text-gold shrink-0">R$ ${priceFormatted}</span>
                        </div>
                        <p class="text-xs text-brand-500 pl-4">${escapeHtml(item.slices)}</p>
                    </div>
                    <div class="flex items-center justify-end gap-1.5 pt-2 border-t border-brand-100">
                        <button onclick="toggleCakeSize(${Number(item.id)})" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${isAvail ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">
                            ${isAvail ? 'Disponível' : 'Esgotado'}
                        </button>
                        <button onclick="editCakeSize(${Number(item.id)})" title="Editar tamanho, fatias e preço" aria-label="Editar tamanho e peso" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-brand-100 text-brand-900 hover:bg-brand-200">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                        <button onclick="deleteCakeSize(${Number(item.id)})" title="Remover tamanho" aria-label="Remover tamanho" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </div>
                `;
                sizesListEl.appendChild(div);
            });
        }
    }

    renderAdminCakeOptionList(massasListEl, cakeMassas, 'massa', 'Nenhuma massa cadastrada.', 'Esgotada', 'da massa', 'massa');
    renderAdminCakeOptionList(recheiosListEl, cakeRecheios, 'recheio', 'Nenhum recheio cadastrado.', 'Esgotado', 'do recheio', 'recheio');
}

function renderAdminCakeOptionList(containerEl, list, type, emptyMessage, unavailableText, editAriaSuffix, deleteAriaSuffix) {
    containerEl.innerHTML = '';
    if (list.length === 0) {
        containerEl.innerHTML = `<p class="text-xs text-brand-500 text-center py-4">${emptyMessage}</p>`;
        return;
    }
    list.forEach(item => {
        const isAvail = item.available !== false;
        const div = document.createElement('div');
        div.className = 'bg-white p-3 rounded-xl border border-brand-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shadow-sm';
        div.innerHTML = `
            <div class="min-w-0 flex items-center gap-2">
                <span class="w-2 h-2 rounded-full shrink-0 ${isAvail ? 'bg-emerald-500' : 'bg-red-400'}"></span>
                <span class="text-sm font-medium ${isAvail ? 'text-brand-900' : 'text-brand-400 line-through'} break-words">${escapeHtml(item.name)}</span>
            </div>
            <div class="flex items-center justify-end gap-1.5 shrink-0">
                <button onclick="toggleCakeOption('${type}', ${Number(item.id)})" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${isAvail ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">
                    ${isAvail ? 'Disponível' : unavailableText}
                </button>
                <button onclick="editCakeOption('${type}', ${Number(item.id)})" title="Editar nome" aria-label="Editar nome ${editAriaSuffix}" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-brand-100 text-brand-900 hover:bg-brand-200">
                    <i class="fa-solid fa-pen"></i>
                </button>
                <button onclick="deleteCakeOption('${type}', ${Number(item.id)})" title="Remover" aria-label="Remover ${deleteAriaSuffix}" class="px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        `;
        containerEl.appendChild(div);
    });
}

function addCakeSize(event) {
    event.preventDefault();
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const nameEl = document.getElementById('new-size-name-input');
    const slicesEl = document.getElementById('new-size-slices-input');
    const priceEl = document.getElementById('new-size-price-input');

    const name = nameEl.value.trim();
    const slices = slicesEl.value.trim();
    const price = parseFloat(priceEl.value);

    if (!name || !slices || !Number.isFinite(price) || price <= 0) {
        showToast('Dados Inválidos', 'Informe tamanho/peso, fatias e um preço válido.');
        return;
    }

    cakeSizes.push({ id: Date.now(), name, slices, price, available: true });
    nameEl.value = '';
    slicesEl.value = '';
    priceEl.value = '';
    saveCakeOptionsStorage();
    showToast('Tamanho Adicionado', `"${name}" (R$ ${price.toFixed(2).replace('.', ',')}) foi incluído.`);
}

function toggleCakeSize(id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const item = cakeSizes.find(s => s.id === id);
    if (!item) return;
    item.available = item.available === false ? true : false;
    saveCakeOptionsStorage();
    showToast('Disponibilidade Atualizada', `${item.name}: ${item.available ? 'Disponível' : 'Esgotado'}`);
}

function closeAdminCakeEditModal() {
    const modal = document.getElementById('admin-cake-edit-modal');
    if (modal) modal.classList.add('hidden');
}

function editCakeSize(id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const item = cakeSizes.find(s => s.id === id);
    if (!item) return;

    document.getElementById('admin-cake-edit-title').innerText = 'Editar Tamanho, Fatias e Preço';
    document.getElementById('admin-cake-edit-name-label').innerText = 'Tamanho e Peso';
    document.getElementById('admin-cake-edit-type').value = 'size';
    document.getElementById('admin-cake-edit-id').value = String(item.id);
    document.getElementById('admin-cake-edit-name').value = item.name;
    document.getElementById('admin-cake-edit-slices').value = item.slices || '';
    document.getElementById('admin-cake-edit-price').value = Number(item.price) || 95;
    document.getElementById('admin-cake-edit-size-fields').classList.remove('hidden');
    document.getElementById('admin-cake-edit-modal').classList.remove('hidden');
}

function saveAdminCakeEdit(event) {
    event.preventDefault();
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const type = document.getElementById('admin-cake-edit-type').value;
    const id = Number(document.getElementById('admin-cake-edit-id').value);
    const newName = document.getElementById('admin-cake-edit-name').value.trim();
    if (!newName) return;

    if (type === 'size') {
        const item = cakeSizes.find(s => s.id === id);
        if (!item) return;
        const newSlices = document.getElementById('admin-cake-edit-slices').value.trim();
        const parsedPrice = parseFloat(String(document.getElementById('admin-cake-edit-price').value).replace(',', '.'));
        item.name = newName;
        if (newSlices) item.slices = newSlices;
        if (Number.isFinite(parsedPrice) && parsedPrice > 0) {
            item.price = parsedPrice;
        }
        closeAdminCakeEditModal();
        saveCakeOptionsStorage();
        showToast('Tamanho Atualizado', `${item.name} — R$ ${item.price.toFixed(2).replace('.', ',')}`);
    } else {
        const list = type === 'massa' ? cakeMassas : cakeRecheios;
        const item = list.find(i => i.id === id);
        if (!item) return;
        item.name = newName;
        closeAdminCakeEditModal();
        saveCakeOptionsStorage();
        showToast('Opção Atualizada', `Nome alterado para "${item.name}".`);
    }
}

function deleteCakeSize(id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const item = cakeSizes.find(s => s.id === id);
    const label = item ? `"${item.name}"` : 'esta opção de tamanho e peso';
    openAdminConfirmModal(
        'Remover Tamanho e Peso',
        `Deseja realmente remover ${label} do personalizador de bolos?`,
        () => {
            cakeSizes = cakeSizes.filter(s => s.id !== id);
            saveCakeOptionsStorage();
            showToast('Tamanho Removido', 'Opção de tamanho excluída com sucesso.');
        }
    );
}

function addCakeOption(event, type) {
    event.preventDefault();
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const inputEl = document.getElementById(type === 'massa' ? 'new-massa-input' : 'new-recheio-input');
    const name = inputEl.value.trim();
    if (!name) return;

    if (type === 'massa') {
        cakeMassas.push({ id: Date.now(), name, available: true });
        showToast('Massa Adicionada', `"${name}" foi incluída nas opções.`);
    } else {
        cakeRecheios.push({ id: Date.now(), name, available: true });
        showToast('Recheio Adicionado', `"${name}" foi incluído nas opções.`);
    }
    inputEl.value = '';
    saveCakeOptionsStorage();
}

function toggleCakeOption(type, id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const list = type === 'massa' ? cakeMassas : cakeRecheios;
    const item = list.find(i => i.id === id);
    if (!item) return;
    item.available = item.available === false ? true : false;
    saveCakeOptionsStorage();
    showToast('Disponibilidade Atualizada', `${item.name}: ${item.available ? 'Disponível' : 'Indisponível'}`);
}

function editCakeOption(type, id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const list = type === 'massa' ? cakeMassas : cakeRecheios;
    const item = list.find(i => i.id === id);
    if (!item) return;

    document.getElementById('admin-cake-edit-title').innerText = type === 'massa' ? 'Editar Massa' : 'Editar Recheio';
    document.getElementById('admin-cake-edit-name-label').innerText = type === 'massa' ? 'Nome da Massa' : 'Nome do Recheio';
    document.getElementById('admin-cake-edit-type').value = type;
    document.getElementById('admin-cake-edit-id').value = String(item.id);
    document.getElementById('admin-cake-edit-name').value = item.name;
    document.getElementById('admin-cake-edit-size-fields').classList.add('hidden');
    document.getElementById('admin-cake-edit-modal').classList.remove('hidden');
}

function deleteCakeOption(type, id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const list = type === 'massa' ? cakeMassas : cakeRecheios;
    const item = list.find(i => i.id === id);
    const label = item ? `"${item.name}"` : `esta opção de ${type === 'massa' ? 'massa' : 'recheio'}`;
    openAdminConfirmModal(
        type === 'massa' ? 'Remover Massa' : 'Remover Recheio',
        `Deseja realmente remover ${label} das opções disponíveis?`,
        () => {
            if (type === 'massa') {
                cakeMassas = cakeMassas.filter(i => i.id !== id);
            } else {
                cakeRecheios = cakeRecheios.filter(i => i.id !== id);
            }
            saveCakeOptionsStorage();
            showToast('Opção Removida', 'Item excluído com sucesso.');
        }
    );
}

function mapApiOrderToUi(o) {
    const formattedId = typeof o.id === 'number' || /^\d+$/.test(String(o.id))
        ? `#ENC-${String(o.id).padStart(4, '0')}`
        : String(o.id);
    return {
        id: formattedId,
        rawId: o.id,
        client: o.customer_name || o.client || 'Cliente',
        phone: o.customer_phone || o.phone || '',
        type: o.delivery_type === 'pickup' ? 'retirada' : (o.delivery_type || o.type || 'delivery'),
        address: o.address || '',
        items: (o.items || []).map(it => ({
            name: it.name || 'Item',
            qty: Number(it.quantity ?? it.qty) || 1,
            price: Number(it.price) || 0,
            details: it.details || ''
        })),
        total: Number(o.total_amount ?? o.total) || 0,
        payment: o.payment_method || o.payment || 'Pix',
        status: o.status || 'Pedido Recebido',
        date: formatOrderDate(o.created_at) || o.date || 'Hoje'
    };
}

async function loadAdminOrders(silent = false, appendMore = false) {
    if (isAdminAuthenticated && adminToken) {
        try {
            const targetOffset = appendMore ? ordersCurrentOffset + ORDERS_PAGE_LIMIT : 0;
            const res = await fetchWithTimeout(
                `${API_BASE}/orders?limit=${ORDERS_PAGE_LIMIT}&offset=${targetOffset}`,
                { headers: { 'Authorization': `Bearer ${adminToken}` } },
                8000
            );
            if (res.ok) {
                const hasMoreHdr = res.headers && typeof res.headers.get === 'function'
                    ? res.headers.get('X-Has-More')
                    : null;
                const apiOrders = await res.json();
                if (Array.isArray(apiOrders)) {
                    const mapped = apiOrders.map(mapApiOrderToUi);
                    ordersCurrentOffset = targetOffset;
                    ordersHasMore = hasMoreHdr === 'true' || apiOrders.length === ORDERS_PAGE_LIMIT;

                    if (appendMore) {
                        const existingIds = new Set(orders.map(o => String(o.id)));
                        for (const m of mapped) {
                            if (!existingIds.has(String(m.id))) orders.push(m);
                        }
                        localStorage.setItem('encantos_orders', JSON.stringify(orders));
                        updateAdminBadge();
                        renderAdminOrdersDOM();
                        return;
                    }

                    if (silent && knownOrderIds.size > 0) {
                        const newArrivals = mapped.filter(m => !knownOrderIds.has(String(m.id)));
                        if (newArrivals.length > 0) {
                            playNewOrderSound();
                            const newest = newArrivals[0];
                            showToast('🔔 Novo Pedido Recebido!', `${newest.id} — ${newest.client}`);
                        }
                    }

                    knownOrderIds = new Set(mapped.map(m => String(m.id)));
                    const nextSignature = mapped.map(m => `${m.id}:${m.status}:${m.total}`).join('|');
                    const hasChanged = nextSignature !== lastOrdersSignature;
                    lastOrdersSignature = nextSignature;
                    orders = mapped;

                    if (hasChanged || !silent) {
                        localStorage.setItem('encantos_orders', JSON.stringify(orders));
                        updateAdminBadge();
                        renderAdminOrdersDOM();
                    }
                    return;
                }
            }
        } catch (e) {}
    }
    if (!silent) {
        renderAdminOrdersDOM();
    }
}

function loadMoreAdminOrders() {
    loadAdminOrders(false, true);
}

function renderAdminOrdersDOM() {
    const container = document.getElementById('admin-orders-list');
    if (!container) return;
    container.innerHTML = '';
    document.getElementById('admin-order-count').innerText = orders.length;
    document.getElementById('admin-product-count').innerText = products.length;

    if (orders.length === 0) {
        container.innerHTML = `<p class="text-xs text-brand-500 text-center py-8">Nenhum pedido registrado no momento.</p>`;
        return;
    }

    orders.forEach((ord, index) => {
        let itemsListHtml = '';
        ord.items.forEach(it => {
            itemsListHtml += `<li class="text-xs text-brand-700">• ${Number(it.qty) || 1}x ${escapeHtml(it.name)} (${escapeHtml(it.details || '')})</li>`;
        });

        const div = document.createElement('div');
        div.className = 'bg-brand-50 p-6 rounded-2xl border border-brand-200 shadow-sm space-y-4';
        div.innerHTML = `
            <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-brand-200 pb-3">
                <div>
                    <span class="font-bold text-brand-900 text-lg">${escapeHtml(ord.id)}</span>
                    <span class="text-xs text-brand-500 ml-2">${escapeHtml(ord.date)}</span>
                </div>
                <div class="flex items-center space-x-2">
                    <select onchange="updateOrderStatus(${index}, this.value)" class="text-xs p-2 border border-brand-200 rounded-lg font-bold bg-white text-brand-900 focus:outline-none">
                        <option value="Pedido Recebido" ${ord.status === 'Pedido Recebido' ? 'selected' : ''}>Pedido Recebido</option>
                        <option value="Em Produção" ${ord.status === 'Em Produção' ? 'selected' : ''}>Em Produção</option>
                        <option value="Saiu para Entrega" ${ord.status === 'Saiu para Entrega' ? 'selected' : ''}>Saiu para Entrega</option>
                        <option value="Concluído" ${ord.status === 'Concluído' ? 'selected' : ''}>Concluído</option>
                    </select>
                </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-brand-700">
                <div><strong class="text-brand-900">Cliente:</strong> ${escapeHtml(ord.client)}</div>
                <div><strong class="text-brand-900">Telefone:</strong> ${escapeHtml(ord.phone)}</div>
                <div><strong class="text-brand-900">Tipo:</strong> ${ord.type === 'delivery' ? 'Entrega' : ord.type === 'table' ? 'Consumo na Mesa' : 'Retirada'}</div>
                <div class="sm:col-span-2"><strong class="text-brand-900">Local/Endereço:</strong> ${escapeHtml(ord.address)}</div>
                <div><strong class="text-brand-900">Pagamento:</strong> ${escapeHtml(ord.payment)}</div>
                <div><strong class="text-brand-900">Total:</strong> R$ ${(Number(ord.total) || 0).toFixed(2).replace('.', ',')}</div>
            </div>
            <div class="pt-2 border-t border-brand-200">
                <p class="text-[11px] font-bold uppercase text-brand-500 mb-1">Itens:</p>
                <ul class="space-y-1">${itemsListHtml}</ul>
            </div>
        `;
        container.appendChild(div);
    });

    if (ordersHasMore) {
        const moreBtnWrap = document.createElement('div');
        moreBtnWrap.className = 'pt-3 text-center';
        moreBtnWrap.innerHTML = `<button onclick="loadMoreAdminOrders()" class="px-5 py-2.5 rounded-xl bg-brand-100 hover:bg-brand-200 text-brand-900 text-xs font-bold transition">Carregar pedidos anteriores</button>`;
        container.appendChild(moreBtnWrap);
    }
}

function renderAdminProducts() {
    const container = document.getElementById('admin-products-list');
    document.getElementById('admin-product-count').innerText = products.length;
    container.innerHTML = '';

    products.forEach(prod => {
        const isAvail = prod.available !== false;
        const div = document.createElement('div');
        div.className = 'bg-brand-50 p-4 rounded-2xl border border-brand-200 flex items-center justify-between gap-4';
        div.innerHTML = `
            <div class="flex items-center space-x-3 min-w-0">
                <img src="${escapeHtml(optimizeImageUrl(prod.image, 160))}" alt="${escapeHtml(prod.name)}" width="64" height="64" loading="lazy" decoding="async" class="w-16 h-16 rounded-xl object-cover border border-brand-200 shrink-0" onerror="this.src='https://placehold.co/160x160/f4efe6/684d30?text=Encantos'">
                <div class="min-w-0">
                    <span class="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-brand-200 text-brand-900">${escapeHtml(prod.category)}</span>
                    <h4 class="font-bold text-sm text-brand-900 truncate mt-1">${escapeHtml(prod.name)}</h4>
                    <p class="text-xs font-bold text-gold">R$ ${(Number(prod.price) || 0).toFixed(2).replace('.', ',')}</p>
                </div>
            </div>
            <div class="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 shrink-0">
                <button onclick="toggleAdminProductAvailability(${Number(prod.id)})" class="px-3 py-1.5 rounded-lg text-xs font-bold ${isAvail ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}">
                    ${isAvail ? 'Ativo' : 'Esgotado'}
                </button>
                <button onclick="openAdminProductModal(${Number(prod.id)})" aria-label="Editar produto" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-brand-200 text-brand-900 hover:bg-brand-300">
                    <i class="fa-solid fa-pen"></i>
                </button>
                <button onclick="deleteAdminProduct(${Number(prod.id)})" aria-label="Excluir produto" class="px-3 py-1.5 rounded-lg text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        `;
        container.appendChild(div);
    });
}

function updateAdminProductImagePreview(src, fileNameText = '') {
    const previewImg = document.getElementById('admin-prod-image-preview');
    const placeholder = document.getElementById('admin-prod-image-placeholder');
    const uploadLabel = document.getElementById('admin-prod-upload-label');
    const fileNameEl = document.getElementById('admin-prod-file-name');

    if (src) {
        previewImg.src = src;
        previewImg.classList.remove('hidden');
        placeholder.classList.add('hidden');
        uploadLabel.innerText = 'Trocar Foto';
        fileNameEl.innerText = fileNameText || 'Foto atual selecionada';
    } else {
        previewImg.src = '';
        previewImg.classList.add('hidden');
        placeholder.classList.remove('hidden');
        uploadLabel.innerText = 'Enviar Foto do Produto';
        fileNameEl.innerText = 'Formatos aceitos: JPG, PNG ou WEBP';
    }
}

function handleProductImageUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function(e) {
        const img = new Image();
        img.onload = async function() {
            const maxDim = 800;
            let width = img.width;
            let height = img.height;
            if (width > maxDim || height > maxDim) {
                if (width > height) {
                    height = Math.round((height * maxDim) / width);
                    width = maxDim;
                } else {
                    width = Math.round((width * maxDim) / height);
                    height = maxDim;
                }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            let compressedDataUrl = canvas.toDataURL('image/webp', 0.82);
            if (!compressedDataUrl.startsWith('data:image/webp')) {
                compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
            }

            document.getElementById('admin-prod-image').value = compressedDataUrl;
            updateAdminProductImagePreview(compressedDataUrl, `☁️ Enviando "${file.name}" para o Cloudinary...`);
            isUploadingProductImage = true;
            const saveBtn = document.getElementById('admin-prod-save-btn');
            if (saveBtn) saveBtn.disabled = true;

            try {
                const res = await fetchWithTimeout(`${API_BASE}/upload`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${adminToken}`
                    },
                    body: JSON.stringify({ image: compressedDataUrl })
                }, 15000);
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.url) {
                        document.getElementById('admin-prod-image').value = data.url;
                        if (data.provider === 'cloudinary') {
                            updateAdminProductImagePreview(data.url, `☁️ Salvo no Cloudinary (${file.name})`);
                            showToast('Foto na Nuvem', 'Imagem enviada para o Cloudinary com sucesso!');
                        } else {
                            updateAdminProductImagePreview(data.url, `Foto otimizada pronta (${file.name})`);
                        }
                    }
                } else {
                    updateAdminProductImagePreview(compressedDataUrl, `Foto local selecionada (${file.name})`);
                }
            } catch (err) {
                updateAdminProductImagePreview(compressedDataUrl, `Foto local selecionada (${file.name})`);
            } finally {
                isUploadingProductImage = false;
                if (saveBtn) saveBtn.disabled = false;
            }
        };
        img.src = e.target.result;
    };
    reader.readAsDataURL(file);
}

function openAdminProductModal(id = null) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const modal = document.getElementById('admin-product-modal');
    const fileInput = document.getElementById('admin-prod-file');
    if (fileInput) fileInput.value = '';

    if (id) {
        const prod = products.find(p => p.id === id);
        if (!prod) return;
        document.getElementById('admin-prod-modal-title').innerText = 'Editar Produto';
        document.getElementById('admin-prod-id').value = prod.id;
        document.getElementById('admin-prod-name').value = prod.name;
        document.getElementById('admin-prod-category').value = prod.category;
        document.getElementById('admin-prod-price').value = prod.price;
        document.getElementById('admin-prod-desc').value = prod.desc;
        document.getElementById('admin-prod-image').value = prod.image;
        updateAdminProductImagePreview(prod.image, 'Foto atual do produto');
    } else {
        document.getElementById('admin-prod-modal-title').innerText = 'Novo Produto no Cardápio';
        document.getElementById('admin-prod-id').value = '';
        document.getElementById('admin-prod-name').value = '';
        document.getElementById('admin-prod-category').value = 'bolos';
        document.getElementById('admin-prod-price').value = '';
        document.getElementById('admin-prod-desc').value = '';
        document.getElementById('admin-prod-image').value = '';
        updateAdminProductImagePreview('');
    }
    modal.classList.remove('hidden');
}

function closeAdminProductModal() {
    document.getElementById('admin-product-modal').classList.add('hidden');
}

// UI Otimista com Rollback automático em caso de erro da API (#14)
async function saveAdminProduct(event) {
    event.preventDefault();
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const id = document.getElementById('admin-prod-id').value;
    const name = document.getElementById('admin-prod-name').value.trim();
    const category = document.getElementById('admin-prod-category').value;
    const price = parseFloat(document.getElementById('admin-prod-price').value);
    const desc = document.getElementById('admin-prod-desc').value.trim();
    const image = document.getElementById('admin-prod-image').value.trim() || 'https://images.unsplash.com/photo-1578985545062-69928b1d9587?auto=format&fit=crop&w=600&q=80';

    const previousSnapshot = products.map(p => ({ ...p }));
    closeAdminProductModal();

    if (id) {
        const idx = products.findIndex(p => p.id === Number(id));
        if (idx !== -1) {
            products[idx] = { ...products[idx], name, category, price, desc, image };
        }
        saveProductsLocalStorage();
        renderFeaturedProducts();
        applyFilters();
        renderAdminProducts();
        switchAdminSubTab('products');

        try {
            const res = await fetchWithTimeout(`${API_BASE}/products/${id}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ category_id: CATEGORY_ID_MAP[category] || 1, name, description: desc, price, image_url: image })
            }, 12000);
            if (!res.ok) throw new Error('HTTP_' + res.status);
            const saved = await res.json();
            if (saved && idx !== -1 && saved.image_url && saved.image_url !== products[idx].image) {
                products[idx].image = saved.image_url;
                saveProductsLocalStorage();
                renderFeaturedProducts();
                applyFilters();
                renderAdminProducts();
            }
            showToast('Produto Atualizado', `${name} foi atualizado no cardápio.`);
        } catch (e) {
            products = previousSnapshot;
            saveProductsLocalStorage();
            renderFeaturedProducts();
            applyFilters();
            renderAdminProducts();
            showToast('Erro ao Salvar', 'Não foi possível atualizar no servidor. Alteração revertida.');
        }
    } else {
        const newId = products.length > 0 ? Math.max(...products.map(p => p.id)) + 1 : 1;
        const localItem = { id: newId, name, category, price, desc, image, available: true, options: [] };
        products.push(localItem);
        saveProductsLocalStorage();
        renderFeaturedProducts();
        applyFilters();
        renderAdminProducts();
        switchAdminSubTab('products');

        try {
            const res = await fetchWithTimeout(`${API_BASE}/products`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${adminToken}`
                },
                body: JSON.stringify({ category_id: CATEGORY_ID_MAP[category] || 1, name, description: desc, price, image_url: image, available: true })
            }, 12000);
            if (!res.ok) throw new Error('HTTP_' + res.status);
            const created = await res.json();
            if (created && created.id) {
                localItem.id = created.id;
                localItem.image = created.image_url || localItem.image;
                saveProductsLocalStorage();
                renderAdminProducts();
            }
            showToast('Produto Criado', `${name} foi adicionado ao cardápio.`);
        } catch (e) {
            products = previousSnapshot;
            saveProductsLocalStorage();
            renderFeaturedProducts();
            applyFilters();
            renderAdminProducts();
            showToast('Erro ao Criar', 'Não foi possível cadastrar no servidor. Alteração revertida.');
        }
    }
}

async function toggleAdminProductAvailability(id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const prod = products.find(p => p.id === id);
    if (!prod) return;
    const prevAvailable = prod.available !== false;
    prod.available = !prevAvailable;

    // Atualiza a UI instantaneamente (UI Otimista)
    saveProductsLocalStorage();
    renderFeaturedProducts();
    applyFilters();
    renderAdminProducts();
    showToast('Disponibilidade Alterada', `${prod.name}: ${prod.available ? 'Ativo' : 'Esgotado'}`);

    try {
        const res = await fetchWithTimeout(`${API_BASE}/products/${id}/toggle`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ available: prod.available })
        }, 8000);
        if (!res.ok) throw new Error('HTTP_' + res.status);
    } catch (e) {
        // Rollback em caso de erro de rede/API
        prod.available = prevAvailable;
        saveProductsLocalStorage();
        renderFeaturedProducts();
        applyFilters();
        renderAdminProducts();
        showToast('Erro de Sincronização', `Não foi possível alterar "${prod.name}". Estado restaurado.`);
    }
}

function deleteAdminProduct(id) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const prod = products.find(p => p.id === id);
    const label = prod ? `"${prod.name}"` : 'este produto';
    openAdminConfirmModal(
        'Remover Produto do Cardápio',
        `Deseja realmente remover ${label} do cardápio?`,
        async () => {
            const previousSnapshot = [...products];
            products = products.filter(p => p.id !== id);
            saveProductsLocalStorage();
            renderFeaturedProducts();
            applyFilters();
            renderAdminProducts();
            showToast('Produto Removido', 'O item foi excluído do cardápio.');

            try {
                const res = await fetchWithTimeout(`${API_BASE}/products/${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${adminToken}` }
                }, 8000);
                if (!res.ok) throw new Error('HTTP_' + res.status);
            } catch (e) {
                products = previousSnapshot;
                saveProductsLocalStorage();
                renderFeaturedProducts();
                applyFilters();
                renderAdminProducts();
                showToast('Erro ao Remover', 'Não foi possível excluir no servidor. Produto restaurado.');
            }
        }
    );
}

async function updateOrderStatus(index, newStatus) {
    if (!isAdminAuthenticated) {
        openAdminLoginModal();
        return;
    }
    const ord = orders[index];
    if (!ord) return;
    const prevStatus = ord.status;
    ord.status = newStatus;
    localStorage.setItem('encantos_orders', JSON.stringify(orders));
    showToast('Status Atualizado', `Pedido ${ord.id} alterado para: ${newStatus}`);

    const targetId = ord.rawId || String(ord.id).replace(/^#ENC-/i, '');
    try {
        const res = await fetchWithTimeout(`${API_BASE}/orders/${encodeURIComponent(targetId)}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${adminToken}`
            },
            body: JSON.stringify({ status: newStatus })
        }, 8000);
        if (!res.ok) throw new Error('HTTP_' + res.status);
    } catch (e) {
        ord.status = prevStatus;
        localStorage.setItem('encantos_orders', JSON.stringify(orders));
        renderAdminOrdersDOM();
        showToast('Erro ao Atualizar', `Não foi possível salvar o status do pedido ${ord.id}.`);
    }
}

window.__encantosAdminModuleLoaded = true;
