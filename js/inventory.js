window.AppState = window.AppState || { user: null, inventory: [] };
// js/inventory.js
// Handles car inventory using Rownaa API (offline fallback strictly for file:// preview)

const DEFAULT_FLEET = window.DEFAULT_FLEET = [
  {
    id: 'veh-001',
    name: 'Toyota Axio',
    category: 'Sedan (Economy)',
    image: 'assets/real/toyota-axio.jpg',
    seats: 4,
    bags: 2,
    hasAc: 1,
    serviceTags: ['hourly', 'airport', 'intercity'],
    baseRate: 1500,
    isActive: 1,
    ownerId: 'biz-001',
    currentZone: 'Dhaka',
    vehicleType: 'car',
    approvalStatus: 'approved'
  },
  {
    id: 'veh-002',
    name: 'Toyota Premio',
    category: 'Sedan (Premium)',
    image: 'assets/real/toyota-premio.jpg',
    seats: 4,
    bags: 2,
    hasAc: 1,
    serviceTags: ['hourly', 'airport', 'intercity'],
    baseRate: 2000,
    isActive: 1,
    ownerId: 'biz-001',
    currentZone: 'Dhaka',
    vehicleType: 'car',
    approvalStatus: 'approved'
  },
  {
    id: 'veh-003',
    name: 'Toyota Noah',
    category: 'Microbus',
    image: 'assets/real/toyota-noah.jpg',
    seats: 7,
    bags: 4,
    hasAc: 1,
    serviceTags: ['hourly', 'airport', 'intercity', 'tour'],
    baseRate: 2500,
    isActive: 1,
    ownerId: 'biz-001',
    currentZone: 'Dhaka',
    vehicleType: 'car',
    approvalStatus: 'approved'
  },
  {
    id: 'veh-004',
    name: 'Toyota HiAce',
    category: 'Van / Microbus',
    image: 'assets/real/toyota-hiace.jpg',
    seats: 11,
    bags: 6,
    hasAc: 1,
    serviceTags: ['hourly', 'airport', 'intercity', 'tour', 'corporate'],
    baseRate: 3500,
    isActive: 1,
    ownerId: 'biz-001',
    currentZone: 'Dhaka',
    vehicleType: 'car',
    approvalStatus: 'approved'
  },
  {
    id: 'veh-005',
    name: 'Toyota Prado',
    category: 'Luxury SUV',
    image: 'assets/real/toyota-prado.jpg',
    seats: 5,
    bags: 3,
    hasAc: 1,
    serviceTags: ['hourly', 'airport', 'intercity', 'corporate', 'event'],
    baseRate: 4500,
    isActive: 1,
    ownerId: 'biz-001',
    currentZone: 'Dhaka',
    vehicleType: 'car',
    approvalStatus: 'approved'
  }
];

const DEFAULT_CATEGORIES_FALLBACK = [
  { id: 'sedan_economy', name: 'Sedan Economy', domain: 'car', seats: 4, bags: 2, hasAc: true, baseRate: 1600, perKmRate: 40, image: 'assets/real/toyota-axio.jpg', vehicleCount: 0, isActive: true, showInPublic: true },
  { id: 'sedan_standard', name: 'Sedan (Standard)', domain: 'car', seats: 4, bags: 2, hasAc: true, baseRate: 2000, perKmRate: 40, image: 'assets/real/toyota-premio.jpg', vehicleCount: 0, isActive: true, showInPublic: true },
  { id: 'sedan_premium', name: 'Sedan Premium', domain: 'car', seats: 4, bags: 2, hasAc: true, baseRate: 2800, perKmRate: 40, image: 'assets/real/toyota-premio.jpg', vehicleCount: 0, isActive: true, showInPublic: true },
  { id: 'noah', name: 'Noah', domain: 'car', seats: 7, bags: 4, hasAc: true, baseRate: 3000, perKmRate: 40, image: 'assets/real/toyota-noah.jpg', vehicleCount: 0, isActive: true, showInPublic: true },
  { id: 'hiace', name: 'HiAce', domain: 'car', seats: 11, bags: 6, hasAc: true, baseRate: 4000, perKmRate: 45, image: 'assets/real/toyota-hiace.jpg', vehicleCount: 0, isActive: true, showInPublic: true },
  { id: 'luxury_prado', name: 'Luxury (Prado/Camry)', domain: 'car', seats: 6, bags: 3, hasAc: true, baseRate: 4500, perKmRate: 50, image: 'assets/real/toyota-prado.jpg', vehicleCount: 0, isActive: true, showInPublic: true }
];

function getInvAuthHeaders(isJson = false) {
  const h = isJson ? { 'Content-Type': 'application/json' } : {};
  try {
    const tok = localStorage.getItem('rownaa_token') || localStorage.getItem('rownaa_session_token');
    if (tok && !tok.startsWith('demo-token-')) h['Authorization'] = `Bearer ${tok}`;
  } catch (_) {}
  return h;
}

function isFileMode() {
  return typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
}

class InventoryManagerClass {
  constructor() {
    if (!window.AppState) window.AppState = { user: null, inventory: [] };
  }

  async getAll(includeDeleted = false) {
    if (isFileMode()) {
      const copy = JSON.parse(JSON.stringify(DEFAULT_FLEET));
      window.AppState.inventory = copy;
      return copy;
    }
    try {
      const res = await fetch(`/api/inventory?includeDeleted=${encodeURIComponent(includeDeleted)}`, {
        credentials: 'include',
        headers: getInvAuthHeaders()
      });
      if (!res.ok) return [];
      const json = await res.json();
      const data = Array.isArray(json.data) ? json.data : (Array.isArray(json) ? json : []);
      window.AppState.inventory = data;
      return data;
    } catch (e) {
      console.warn('Network inventory fetch failed:', e);
      return [];
    }
  }

  async getTrash() {
    if (isFileMode()) return [];
    try {
      const res = await fetch('/api/inventory?includeDeleted=only', {
        credentials: 'include',
        headers: getInvAuthHeaders()
      });
      if (!res.ok) return [];
      const json = await res.json();
      return json.data || [];
    } catch (e) {
      return [];
    }
  }

  async getPaginated(options = {}) {
    const {
      page = 1,
      limit = 10,
      search = '',
      category = '',
      sortBy = 'name',
      sortOrder = 'asc',
      includeDeleted = false,
      ownerId = '',
      serviceTag = '',
      zone = '',
      vehicleType = ''
    } = options;

    let cars = [];
    if (isFileMode()) {
      cars = JSON.parse(JSON.stringify(DEFAULT_FLEET));
    } else {
      try {
        const qs = new URLSearchParams();
        qs.set('includeDeleted', String(includeDeleted));
        if (ownerId) qs.set('ownerId', ownerId);
        if (vehicleType) qs.set('vehicleType', vehicleType);
        if (sortBy) qs.set('sortBy', sortBy);
        if (sortOrder) qs.set('sortOrder', sortOrder);

        const res = await fetch(`/api/inventory?${qs.toString()}`, {
          credentials: 'include',
          headers: getInvAuthHeaders()
        });
        if (res.ok) {
          const json = await res.json();
          cars = Array.isArray(json.data) ? json.data : (Array.isArray(json) ? json : []);
        }
      } catch (e) {
        console.warn('Inventory network fetch error:', e);
        cars = [];
      }
    }

    if (!window.AppState) window.AppState = { user: null, inventory: [] };
    window.AppState.inventory = cars;

    if (search) {
      const s = search.toLowerCase();
      cars = cars.filter(c =>
        (c.name && c.name.toLowerCase().includes(s)) ||
        (c.category && c.category.toLowerCase().includes(s)) ||
        (c.registration && c.registration.toLowerCase().includes(s)) ||
        (c.id && c.id.toLowerCase().includes(s)) ||
        String(c.seats || '').includes(s)
      );
    }

    if (category) {
      const cat = category.toLowerCase();
      cars = cars.filter(c =>
        (c.category && c.category.toLowerCase().includes(cat)) ||
        (c.name && c.name.toLowerCase().includes(cat))
      );
    }

    if (zone && zone !== 'Anywhere') {
      const z = zone.toLowerCase();
      cars = cars.filter(c => {
        const cz = (c.currentZone || c.zone || '').toLowerCase();
        const reg = (c.registration || '').toLowerCase();
        return !cz || cz.includes(z) || reg.includes(z);
      });
    }

    if (serviceTag && serviceTag !== 'all' && serviceTag !== 'All Services') {
      cars = cars.filter(c =>
        !c.serviceTags ||
        c.serviceTags.length === 0 ||
        (Array.isArray(c.serviceTags) && c.serviceTags.includes(serviceTag)) ||
        (typeof c.serviceTags === 'string' && c.serviceTags.includes(serviceTag))
      );
    }

    cars.sort((a, b) => {
      let valA = a[sortBy];
      let valB = b[sortBy];
      if (sortBy === 'rating') {
        valA = Number(a.rating || 0);
        valB = Number(b.rating || 0);
      } else if (sortBy === 'baseRate' || sortBy === 'seats') {
        valA = Number(valA || 0);
        valB = Number(valB || 0);
      } else {
        valA = String(valA || '').toLowerCase();
        valB = String(valB || '').toLowerCase();
      }
      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    const total = cars.length;
    const totalPages = Math.ceil(total / limit) || 1;
    const startIndex = (page - 1) * limit;
    const paginated = cars.slice(startIndex, startIndex + limit);

    return { data: paginated, total, totalPages, page, limit, currentPage: page };
  }

  async getById(id) {
    if (window.AppState.inventory.length > 0) {
      const cached = window.AppState.inventory.find(c => c.id === id);
      if (cached) return cached;
    }
    const cars = await this.getAll(true);
    return cars.find(c => c.id === id) || null;
  }

  async add(carData) {
    if (isFileMode()) return true;
    try {
      const res = await fetch('/api/inventory', {
        method: 'POST',
        headers: getInvAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify(carData)
      });
      return res.ok;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  async update(id, carData) {
    if (isFileMode()) return true;
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: getInvAuthHeaders(true),
        credentials: 'include',
        body: JSON.stringify(carData)
      });
      return res.ok;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  async restore(id) {
    if (isFileMode()) return true;
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(id)}/restore`, {
        method: 'PATCH',
        headers: getInvAuthHeaders(true),
        credentials: 'include'
      });
      return res.ok;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  async getCategories(opts = {}) {
    if (isFileMode()) return DEFAULT_CATEGORIES_FALLBACK.slice();
    try {
      const qs = new URLSearchParams();
      if (opts.includeInactive) qs.set('includeInactive', '1');
      if (opts.domain) qs.set('domain', opts.domain);
      const qStr = qs.toString();
      const res = await fetch(`/api/inventory/categories${qStr ? '?' + qStr : ''}`, {
        headers: getInvAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.categories)) return data.categories;
    } catch (_) {}
    return DEFAULT_CATEGORIES_FALLBACK.slice();
  }

  async delete(id, hard = false) {
    if (isFileMode()) return true;
    try {
      const res = await fetch(`/api/inventory/${encodeURIComponent(id)}${hard ? '?hard=true' : ''}`, {
        method: 'DELETE',
        headers: getInvAuthHeaders(),
        credentials: 'include'
      });
      return res.ok;
    } catch (err) {
      console.error(err);
      return false;
    }
  }
}

window.InventoryManager = new InventoryManagerClass();
