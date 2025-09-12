(() => {
  // ========= Config & state =========
  let products = [];
  let deliveryRates = [];
  let cart = [];

  // ========= Helpers =========
  const $ = (id) => document.getElementById(id);
  const debounce = (fn, wait = 300) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), wait);
    };
  };

  function normalizeCEP(cep) {
    return (cep || "").replace(/\D/g, "");
  }

  // escolhe o intervalo mais específico se houver sobreposição
  function calculateDelivery(cep) {
    try {
      const norm = normalizeCEP(cep);
      if (!norm || norm.length < 8 || deliveryRates.length === 0) return { price: 0, bairro: "" };
      const n = parseInt(norm, 10);
      let best = null;
      for (const rate of deliveryRates) {
        const s = parseInt(normalizeCEP(rate.start), 10);
        const e = parseInt(normalizeCEP(rate.end), 10);
        if (isNaN(s) || isNaN(e)) continue;
        if (n >= s && n <= e) {
          const span = e - s;
          if (!best || span < best.span) {
            best = { price: rate.price || 0, bairro: rate.bairro || "", span };
          }
        }
      }
      return best ? { price: best.price, bairro: best.bairro } : { price: 10, bairro: "Outro" };
    } catch (err) {
      console.error("Erro em calculateDelivery:", err);
      return { price: 10, bairro: "Outro" };
    }
  }

  // Busca ViaCEP com timeout para não travar a UI
  async function getAddressByCEP(cep, timeoutMs = 5000) {
    const norm = normalizeCEP(cep);
    if (!norm || norm.length < 8) return null;
    const controller = new AbortController();
    const id = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${norm}/json/`, { signal: controller.signal });
      clearTimeout(id);
      if (!res.ok) throw new Error("Erro na API ViaCEP");
      const data = await res.json();
      if (data.erro) return null;
      return `${data.logradouro || ""}${data.logradouro ? ", " : ""}${data.bairro || ""}${data.localidade ? ", " : ""}${data.localidade || ""}`.replace(/(^, |, $)/g, "");
    } catch (err) {
      if (err.name === "AbortError") console.warn("ViaCEP timeout/abort");
      else console.error("Erro ao buscar CEP:", err);
      return null;
    }
  }

  // ========= Data loading =========
  async function loadData() {
    try {
      const p = await fetch("./data/products.json");
      if (!p.ok) throw new Error("Erro ao carregar products.json");
      const pd = await p.json();
      products = Array.isArray(pd) ? pd : pd.products || [];
    } catch (err) {
      console.error("Falha ao carregar produtos:", err);
      products = [];
    }

    try {
      const d = await fetch("./data/delivery.json");
      if (!d.ok) throw new Error("Erro ao carregar delivery.json");
      const dd = await d.json();
      deliveryRates = Array.isArray(dd) ? dd : dd.delivery || [];
    } catch (err) {
      console.error("Falha ao carregar taxas de entrega:", err);
      deliveryRates = [];
    }
  }

  // ========= Render produtos =========
  function renderProducts(filterCategory = "all", search = "") {
    try {
      const grid = $("productsGrid");
      if (!grid) return;
      grid.innerHTML = "";
      const filtered = products.filter((p) => {
        const name = (p.name || "").toLowerCase();
        const desc = (p.description || "").toLowerCase();
        const q = search.toLowerCase();
        return (filterCategory === "all" || p.category === filterCategory) && (name.includes(q) || desc.includes(q));
      });

      if (filtered.length === 0) {
        grid.innerHTML = `<p class="empty-msg">Nenhum produto encontrado</p>`;
        return;
      }

      filtered.forEach((product) => {
        const card = document.createElement("div");
        card.className = "product-card";
        card.innerHTML = `
          <div class="product-image">
            ${product.image ? `<img src="${product.image}" alt="${product.name}"/>` : "Imagem"}
          </div>
          <div class="product-info">
            <div class="product-name">${product.name || "Sem nome"}</div>
            <div class="product-desc">${product.description || "Sem descrição"}</div>
            <div class="product-footer">
              <span class="product-price">R$ ${(product.price || 0).toFixed(2)}</span>
              <button class="add-btn" data-id="${product.id || 0}">+ Adicionar</button>
            </div>
          </div>
        `;
        grid.appendChild(card);
      });
    } catch (err) {
      console.error("Erro em renderProducts:", err);
    }
  }

  // ========= Carrinho =========
  function addToCart(id) {
    try {
      const item = products.find((p) => p.id === id);
      if (!item) return;
      const cartItem = cart.find((c) => c.id === id);
      if (cartItem) cartItem.qty++;
      else cart.push({ ...item, qty: 1 });
      renderCart();
    } catch (err) {
      console.error("Erro em addToCart:", err);
    }
  }

  function removeFromCart(id) {
    try {
      cart = cart.filter((c) => c.id !== id);
      renderCart();
    } catch (err) {
      console.error("Erro em removeFromCart:", err);
    }
  }

  function renderCart() {
    try {
      const list = $("cartList");
      const count = $("cartCount");
      const totalEl = $("cartTotal");
      const checkoutBtn = $("checkoutBtn");
      if (!list || !count || !totalEl || !checkoutBtn) return;

      const cep = $("cepInput")?.value || "";
      const cepValido = /^\d{5}-?\d{3}$/.test(cep);
      const deliveryInfo = cepValido ? calculateDelivery(cep) : { price: 0, bairro: "" };
      const delivery = deliveryInfo.price;
      const bairro = deliveryInfo.bairro || "";

      if (cart.length === 0) {
        list.innerHTML = `<p class="cart-empty">Seu carrinho está vazio</p>`;
        count.textContent = 0;
        totalEl.innerHTML = `<div>Subtotal: R$ 0,00</div><div>Frete: R$ ${delivery.toFixed(2)}</div><div>Total: R$ 0,00</div>`;
        checkoutBtn.disabled = true;
        return;
      }

      // items
      list.innerHTML = "";
      cart.forEach((item) => {
        const div = document.createElement("div");
        div.className = "cart-item";
        div.innerHTML = `
          <div class="cart-item-info">
            <div class="cart-item-name">${item.name || "Sem nome"} x${item.qty}</div>
            <div class="cart-item-price">R$ ${(item.price * item.qty).toFixed(2)}</div>
          </div>
          <button class="remove-btn" data-id="${item.id}">✖</button>
        `;
        list.appendChild(div);
      });

      const subtotal = cart.reduce((sum, item) => sum + (item.price || 0) * item.qty, 0);
      const total = subtotal + delivery;

      count.textContent = cart.reduce((sum, item) => sum + item.qty, 0);

      // show separate lines; include bairro if exists
      let html = `<div>Subtotal: R$ ${subtotal.toFixed(2)}</div>`;
      html += `<div>Frete${bairro ? " (" + bairro + ")" : ""}: R$ ${delivery.toFixed(2)}</div>`;
      html += `<div>Total: R$ ${total.toFixed(2)}</div>`;

      // pedido mínimo
      if (subtotal < 10) {
        checkoutBtn.disabled = true;
        html += `<div style="color:var(--strawberry);font-weight:700;margin-top:6px;">Pedido mínimo: R$ 10,00 (adicione R$ ${(10 - subtotal).toFixed(2)})</div>`;
      } else {
        // não habilitamos checkout apenas por causa do CEP — só pelo mínimo
        checkoutBtn.disabled = false;
      }

      totalEl.innerHTML = html;
    } catch (err) {
      console.error("Erro em renderCart:", err);
    }
  }

  function loadCategories() {
    try {
      const categoryFilter = $("categoryFilter");
      if (!categoryFilter) return;
      categoryFilter.innerHTML = `<option value="all">Todas</option>`;
      const categories = [...new Set(products.map((p) => p.category || "Sem categoria"))];
      categories.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c;
        opt.textContent = c;
        categoryFilter.appendChild(opt);
      });
    } catch (err) {
      console.error("Erro em loadCategories:", err);
    }
  }

  // ========= Eventos (setados após load) =========
  function attachEventHandlers() {
    // delegação produtos
    $("productsGrid")?.addEventListener("click", (e) => {
      try {
        if (e.target.classList.contains("add-btn")) {
          const id = Number(e.target.dataset.id);
          addToCart(id);
        }
      } catch (err) { console.error(err); }
    });

    // delegação remove
    $("cartList")?.addEventListener("click", (e) => {
      try {
        if (e.target.classList.contains("remove-btn")) {
          const id = Number(e.target.dataset.id);
          removeFromCart(id);
        }
      } catch (err) { console.error(err); }
    });

    // search / category
    $("searchInput")?.addEventListener("input", (e) => {
      try {
        const categoryFilter = $("categoryFilter");
        renderProducts(categoryFilter?.value || "all", e.target.value);
      } catch (err) { console.error(err); }
    });

    $("categoryFilter")?.addEventListener("change", (e) => {
      try {
        const searchValue = $("searchInput")?.value || "";
        renderProducts(e.target.value, searchValue);
      } catch (err) { console.error(err); }
    });

    // debounce CEP input (não chama rede nem heavy ops)
    $("cepInput")?.addEventListener("input", debounce(() => {
      try {
        renderCart();
      } catch (err) { console.error(err); }
    }, 300));

    // checkout
    $("checkoutBtn")?.addEventListener("click", async () => {
      try {
        const name = $("customerName")?.value?.trim() || "";
        const phone = $("customerPhone")?.value?.trim() || "";
        const cep = $("cepInput")?.value?.trim() || "";
        const houseNumber = $("houseNumber")?.value?.trim() || "";
        const addressType = $("addressType")?.value || "";
        const note = $("orderNote")?.value?.trim() || "";

        const subtotal = cart.reduce((sum, item) => sum + (item.price || 0) * item.qty, 0);
        if (subtotal < 10) {
          alert(`Pedido mínimo R$10,00. Faltam R$ ${(10 - subtotal).toFixed(2)}.`);
          return;
        }

        if (!/^\d{10,11}$/.test(phone)) {
          alert("Digite um telefone válido (apenas números, DDD+telefone).");
          return;
        }

        if (!/^\d{5}-?\d{3}$/.test(cep)) {
          alert("Digite um CEP válido (00000-000).");
          return;
        }

        // calcula frete e pega bairro
        const deliveryInfo = calculateDelivery(cep);
        const delivery = deliveryInfo.price;
        const bairro = deliveryInfo.bairro || "";

        const total = subtotal + delivery;

        // tenta pegar endereço via ViaCEP (não bloqueia a UI graças ao timeout)
        const address = await getAddressByCEP(cep);
        const fullAddress = address ? `${address}, ${addressType} ${houseNumber}` : `${addressType} ${houseNumber}`;

        // monta mensagem para WhatsApp
        let msg = "🍰 *Pedido* 🍰%0A%0A";
        msg += "👤 Nome: " + encodeURIComponent(name) + "%0A";
        msg += "📞 Telefone: " + encodeURIComponent(phone) + "%0A";
        msg += "🏠 Endereço: " + encodeURIComponent(fullAddress) + "%0A";
        if (bairro) msg += "📍 Bairro calculado: " + encodeURIComponent(bairro) + "%0A";
        if (note) msg += "%0A📝 Observações: " + encodeURIComponent(note) + "%0A%0A";
        msg += "🛒 *Itens*:%0A";
        cart.forEach((item) => {
          msg += "- " + encodeURIComponent(item.name || "Sem nome") + " x" + item.qty + ": R$ " + (item.price * item.qty).toFixed(2) + "%0A";
        });
        msg += "%0A🚚 Entrega: R$ " + delivery.toFixed(2) + "%0A";
        msg += "💰 Total: R$ " + total.toFixed(2) + "%0A";
        msg += "📍 CEP: " + encodeURIComponent(cep);


        const url = `https://wa.me/5533984105872?text=${msg}`;
        window.open(url, "_blank");
      } catch (err) {
        console.error("Erro no checkout:", err);
        alert("Ocorreu um erro ao preparar o pedido. Veja o console para detalhes.");
      }
    });
  }

  // ========= Inicialização =========
  async function init() {
    try {
      await loadData();
      renderProducts();
      loadCategories();
      attachEventHandlers();
      renderCart(); // estado inicial
    } catch (err) {
      console.error("Erro na inicialização:", err);
    }
  }

  // roda
  init();

  // expõe utilitários úteis no scope global para debug (opcional)
  window._shopDebug = {
    getState: () => ({ products, deliveryRates, cart }),
    addToCart,
    removeFromCart,
    renderCart
  };
})();
