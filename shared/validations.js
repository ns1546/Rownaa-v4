const { z } = require('zod');

// Shared Middleware
const validate = (schema) => (req, res, next) => {
    try {
        req.body = schema.parse(req.body);
        next();
    } catch (err) {
        return res.status(400).json({ success: false, error: 'Payload validation failed', details: err.errors });
    }
};

const safePasswordStr = z.string()
    .refine(v => v.trim().length >= 6, 'Password must be at least 6 non-whitespace characters')
    .refine(v => Buffer.byteLength(v, 'utf8') <= 72, 'Password must not exceed 72 bytes');

const safeImageDataOrPath = (maxLen = 8_000_000) => z.string()
    .max(maxLen)
    .refine(v => !/^data:image\/svg\+xml/i.test(v.trim()), 'SVG image uploads are not permitted for security reasons');

// Auth Schemas
const loginSchema = z.object({
    username: z.string().trim().min(3).max(120),
    password: z.string().min(6).max(100),
});

const registerSchema = z.object({
    username: z.string().trim().min(3).max(120),
    password: safePasswordStr,
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(120).optional().or(z.literal('')),
    phone: z.string().trim().min(6).max(30).optional().or(z.literal('')),
    role: z.enum(['customer', 'owner']).optional(),
});

const verifyEmailSchema = z.object({
    identifier: z.string().trim().min(3).max(120).optional(),
    email: z.string().trim().email().max(120).optional(),
    code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be a 6-digit number'),
}).refine(d => Boolean(d.identifier || d.email), {
    message: 'Email or username is required'
});

const resendVerificationSchema = z.object({
    identifier: z.string().trim().min(3).max(120).optional(),
    email: z.string().trim().email().max(120).optional(),
}).refine(d => Boolean(d.identifier || d.email), {
    message: 'Email or username is required'
});

const resetPasswordSchema = z.object({
    identifier: z.string().trim().min(3).max(120).optional(),
    email: z.string().trim().email().max(120).optional(),
    code: z.string().trim().regex(/^\d{6}$/, 'Reset code must be a 6-digit number'),
    newPassword: safePasswordStr,
}).refine(d => Boolean(d.identifier || d.email), {
    message: 'Email or username is required'
});

const googleAuthSchema = z.object({
    credential: z.string().min(10).max(5000),
    role: z.enum(['customer', 'owner', 'driver']).optional(),
});

const changePasswordSchema = z.object({
    currentPassword: z.string().min(1).max(100),
    newPassword: safePasswordStr,
});

const forgotPasswordSchema = z.object({
    identifier: z.string().trim().min(3).max(120).optional(),
    username: z.string().trim().min(3).max(120).optional(),
    email: z.string().trim().min(3).max(120).optional(),
    phone: z.string().trim().min(3).max(40).optional(),
}).refine(d => Boolean(d.identifier || d.username || d.email || d.phone), {
    message: 'Identifier, username, email, or phone is required'
});

// Booking Schemas (Backwards-compatible with passthrough for structured v2 params)
const createBookingSchema = z.object({
    service: z.string().min(2).max(120),
    vehicle: z.string().min(1).max(120).optional(),
    vehicleId: z.string().max(100).optional(),
    serviceType: z.string().max(60).optional(),
    subType: z.enum(['wedding_groom', 'wedding_guest', 'event']).optional(),
    customerName: z.string().max(300).optional(),
    customerPhone: z.string().max(300).optional(),
    pickupLocation: z.string().max(300).optional(),
    dropoffLocation: z.string().max(300).optional(),
    ownerId: z.string().max(100).optional(),
    price: z.string().max(80).optional(),
    dateTime: z.string().max(300).optional(),
    distance: z.number().min(0).max(5000).optional(),
    distanceKm: z.number().min(0).max(5000).optional(),
    nights: z.number().int().min(0).max(60).optional(),
    extraHours: z.number().min(0).max(48).optional(),
    quantity: z.number().int().min(1).max(50).optional(),
    approximateGuestCount: z.number().int().min(0).max(10000).optional(),
    vehicleRows: z.array(z.object({
        category: z.string().min(1).max(80),
        quantity: z.number().int().min(1).max(50)
    })).max(20).optional(),
    rows: z.array(z.object({
        category: z.string().min(1).max(80),
        quantity: z.number().int().min(1).max(50)
    })).max(20).optional(),
}).passthrough();

const updateBookingStatusSchema = z.object({
    status: z.enum(['Pending', 'Confirmed', 'In Progress', 'Ongoing', 'Completed', 'Cancelled']).optional(),
    vehicle: z.string().max(150).optional(),
    vehicleId: z.string().max(100).optional(),
    driverId: z.string().max(100).optional(),
    assignmentId: z.string().max(100).optional(),
    driverName: z.string().max(150).optional(),
    driverPhone: z.string().max(50).optional(),
});

const quoteBookingSchema = z.object({
    carFare: z.number().positive(),
    decorationCharge: z.number().min(0).optional(),
    decorationTier: z.enum(['none', 'standard', 'premium']).optional(),
    advancePercent: z.number().min(0).max(100).optional(),
    notes: z.string().max(1000).optional(),
}).passthrough();

const assignBookingSchema = z.object({
    vehicleId: z.string().min(1),
    driverId: z.string().min(1).optional(),
    assignmentId: z.string().optional(),
    rowIndex: z.number().int().min(0).optional(),
    slotIndex: z.number().int().min(0).optional(),
    rowCarFare: z.number().min(0).optional(),
}).passthrough();

const swapDriverSchema = z.object({
    driverId: z.string().min(1),
    assignmentId: z.string().optional(),
}).passthrough();

const confirmQuoteSchema = z.object({
    paymentMethod: z.string().max(60).optional(),
    transactionRef: z.string().max(120).optional(),
}).strict();

// Pricing Schema
const calculatePricingSchema = z.object({
    service: z.string().min(1).max(60),
    category: z.string().optional(),
    ambulanceCategoryId: z.string().optional(),
    vehicleType: z.string().optional(),
    zone: z.string().optional(),
    distance: z.number().min(0).optional(),
    distanceKm: z.number().min(0).optional(),
    is10Hour: z.boolean().optional(),
    extraHours: z.number().min(0).optional(),
    isRoundTrip: z.boolean().optional(),
    nights: z.number().int().min(0).optional(),
    days: z.number().int().min(1).optional(),
    extraDays: z.number().int().min(0).optional(),
    direction: z.string().optional(),
    isLateNight: z.boolean().optional(),
    routeId: z.string().optional(),
    promoCode: z.string().optional(),
    subType: z.enum(['wedding_groom', 'wedding_guest', 'event']).optional(),
    pickupLocation: z.string().optional(),
    dropoffLocation: z.string().optional(),
    isInsideDhaka: z.boolean().optional(),
    decorationTier: z.enum(['none', 'standard', 'premium']).optional(),
    rows: z.array(z.object({
        category: z.string().min(1),
        quantity: z.number().int().min(1)
    }).passthrough()).optional(),
    vehicleRows: z.array(z.object({
        category: z.string().min(1),
        quantity: z.number().int().min(1)
    }).passthrough()).optional(),
}).passthrough();

// Staff 3-Case Fleet Registration Schema
const staffVehicleSchema = z.object({
    name: z.string().min(2).max(120),
    category: z.string().min(2).max(80),
    categoryId: z.string().max(100).optional().nullable(),
    vehicleType: z.enum(['car', 'ambulance']).optional(),
    model: z.string().optional(),
    year: z.union([z.string(), z.number()]).transform(v => String(v)).optional(),
    color: z.string().optional(),
    registration: z.string().min(2).max(80).optional(),
    seats: z.number().int().min(1).max(50).optional(),
    bags: z.number().int().min(0).max(50).optional(),
    hasAc: z.boolean().optional(),
    baseRate: z.number().min(0).optional(),
    serviceTags: z.union([z.array(z.string()), z.string()]).optional(),
    equipmentChecklist: z.union([z.array(z.string()), z.string()]).optional(),
    photos: z.union([z.array(z.string()), z.string()]).optional(),
    photosJson: z.string().optional(),
    documents: z.union([z.record(z.string(), z.any()), z.array(z.any()), z.string()]).optional(),
    documentsJson: z.string().optional(),
    primaryDriverId: z.string().optional(),
    primaryDriverIndex: z.number().int().min(-1).optional(),
    image: z.string().optional(),
}).passthrough();

const staffDriverSchema = z.object({
    tempId: z.string().optional(),
    name: z.string().min(2).max(120),
    phone: z.string().min(5).max(40),
    emergencyPhone: z.string().optional(),
    licenseNumber: z.string().min(2).max(80),
    licensePhoto: z.string().optional(),
    licenseExpiry: z.string().optional(),
    nidNumber: z.string().optional(),
    nidFront: z.string().optional(),
    nidBack: z.string().optional(),
    photo: z.string().optional(),
    permanentAddress: z.string().optional(),
    presentAddress: z.string().optional(),
    tinNumber: z.string().optional(),
    payoutMethod: z.string().optional(),
    payoutDetails: z.union([z.record(z.string(), z.any()), z.string()]).optional(),
}).passthrough();

const staffOwnerSchema = z.object({
    ownerId: z.string().optional(),
    name: z.string().min(2).max(120),
    phone: z.string().min(5).max(40),
    altPhone: z.string().optional(),
    photo: z.string().optional(),
    permanentAddress: z.string().optional(),
    presentAddress: z.string().optional(),
    nidNumber: z.string().optional(),
    nidFront: z.string().optional(),
    nidBack: z.string().optional(),
    tinNumber: z.string().optional(),
    licenseNumber: z.string().optional(),
    licensePhoto: z.string().optional(),
    licenseExpiry: z.string().optional(),
    emergencyPhone: z.string().optional(),
    payoutMethod: z.string().optional(),
    payoutDetails: z.union([z.record(z.string(), z.any()), z.string()]).optional(),
}).passthrough();

const staffOrganizationSchema = z.object({
    name: z.string().min(2).max(150),
    address: z.string().optional(),
    ownerName: z.string().min(2).max(120),
    ownerPhoto: z.string().optional(),
    phone: z.string().min(5).max(40),
    altPhone: z.string().optional(),
    ownerPermanentAddress: z.string().optional(),
    ownerPresentAddress: z.string().optional(),
    tradeLicenseNumber: z.string().min(2).max(100),
    tradeLicensePhoto: z.string().optional(),
    tradeLicenseExpiry: z.string().optional(),
    ownerNidNumber: z.string().optional(),
    ownerNidFront: z.string().optional(),
    ownerNidBack: z.string().optional(),
    ownerTin: z.string().optional(),
    payoutMethod: z.string().optional(),
    payoutDetails: z.union([z.record(z.string(), z.any()), z.string()]).optional(),
    serviceDomain: z.enum(['car', 'ambulance', 'both']).optional(),
}).passthrough();

const staffRegisterSchema = z.object({
    registrationCase: z.enum(['case_1', 'case_2', 'case_3']),
    serviceDomain: z.enum(['car', 'ambulance', 'both']).default('car'),
    password: z.string().min(6).max(100).optional(),
    ownerId: z.string().optional(),
    owner: staffOwnerSchema.optional(),
    driver: staffDriverSchema.optional(),
    vehicle: staffVehicleSchema.optional(),
    organization: staffOrganizationSchema.optional(),
    drivers: z.array(staffDriverSchema).optional(),
    vehicles: z.array(staffVehicleSchema).optional(),
}).passthrough().superRefine((data, ctx) => {
    if (data.registrationCase === 'case_1') {
        if (!data.owner && !data.driver) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 1 requires owner/driver details', path: ['owner'] });
        }
        const licenseNum = data.owner?.licenseNumber || data.driver?.licenseNumber;
        if (!licenseNum || !String(licenseNum).trim()) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 1 requires licenseNumber on owner or driver', path: ['owner', 'licenseNumber'] });
        }
        if (!data.vehicle && !(data.vehicles && data.vehicles.length > 0)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 1 requires vehicle details', path: ['vehicle'] });
        }
    } else if (data.registrationCase === 'case_2') {
        if (!data.owner) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 2 requires separate owner details', path: ['owner'] });
        }
        if (!data.driver) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 2 requires separate driver details', path: ['driver'] });
        }
        if (!data.vehicle && !(data.vehicles && data.vehicles.length > 0)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 2 requires vehicle details', path: ['vehicle'] });
        }
    } else if (data.registrationCase === 'case_3') {
        if (!data.organization) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 3 requires organization details', path: ['organization'] });
        }
        if (!data.drivers || data.drivers.length === 0) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 3 requires at least 1 driver', path: ['drivers'] });
        }
        if (!data.vehicles || data.vehicles.length === 0) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Case 3 requires at least 1 vehicle', path: ['vehicles'] });
        }
    }
});

// Owner Add Vehicle Schema (supports flat vehicle fields or nested `vehicle` + optional `driver`)
const ownerAddVehicleSchema = z.object({
    name: z.string().min(2).max(120).optional(),
    category: z.string().min(2).max(80).optional(),
    vehicleType: z.enum(['car', 'ambulance']).default('car'),
    registration: z.string().min(2).max(80).optional(),
    model: z.string().optional(),
    year: z.union([z.string(), z.number()]).transform(v => String(v)).optional(),
    color: z.string().optional(),
    seats: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().int().min(1).max(50)).optional(),
    bags: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().int().min(0).max(50)).optional(),
    hasAc: z.boolean().optional(),
    baseRate: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().min(0)).optional(),
    serviceTags: z.union([z.array(z.string()), z.string()]).optional(),
    equipmentChecklist: z.union([z.array(z.string()), z.string()]).optional(),
    photos: z.union([z.array(z.string()), z.string()]).optional(),
    photosJson: z.string().optional(),
    documents: z.union([z.record(z.string(), z.any()), z.array(z.any()), z.string()]).optional(),
    documentsJson: z.string().optional(),
    primaryDriverId: z.string().optional(),
    image: z.string().optional(),
    registrationCase: z.enum(['case_1', 'case_2', 'case_3']).optional(),
    vehicle: staffVehicleSchema.optional(),
    driver: staffDriverSchema.optional(),
}).passthrough().superRefine((data, ctx) => {
    const v = data.vehicle || data;
    if (!v.name || String(v.name).trim().length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Vehicle name is required', path: ['name'] });
    }
    if (!v.category || String(v.category).trim().length < 2) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Vehicle category is required', path: ['category'] });
    }
});

// Inventory Schemas
const createCarSchema = z.object({
    id: z.string().optional(),
    name: z.string().min(2).max(100),
    category: z.string().min(2).max(50),
    image: z.string().optional(),
    seats: z.number().int().min(1).max(50).optional(),
    bags: z.number().int().optional(),
    hasAc: z.boolean().optional(),
    serviceTags: z.union([z.array(z.string()), z.string()]).optional(),
    baseRate: z.number().min(0),
    isActive: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional(),
    ownerId: z.string().nullable().optional(),
    registration: z.string().optional(),
    organizationId: z.string().nullable().optional(),
    vehicleType: z.enum(['car', 'ambulance']).optional(),
    registrationCase: z.enum(['case_1', 'case_2', 'case_3']).optional(),
    primaryDriverId: z.string().nullable().optional(),
    approvalStatus: z.enum(['approved', 'pending', 'rejected']).optional(),
    model: z.string().optional(),
    year: z.union([z.string(), z.number()]).transform(v => String(v)).optional(),
    color: z.string().optional(),
    equipmentChecklist: z.union([z.array(z.string()), z.string()]).optional(),
    photos: z.union([z.array(z.string()), z.string()]).optional(),
    photosJson: z.string().optional(),
    documents: z.union([z.record(z.string(), z.any()), z.array(z.any()), z.string()]).optional(),
    documentsJson: z.string().optional(),
});

const updateCarSchema = createCarSchema.partial().extend({
    categoryId: z.string().trim().max(100).optional().nullable(),
    registrationCase: z.enum(['case_1', 'case_2', 'case_3']).optional(),
    model: z.string().trim().max(120).optional().nullable(),
    year: z.union([z.string(), z.number()]).transform(v => String(v)).optional().nullable(),
    color: z.string().trim().max(60).optional().nullable(),
    kycCompleted: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional(),
    isFlashProfile: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional(),
});

const adminVerifyFlashSchema = z.object({
    userId: z.string().trim().max(100).optional().nullable(),
    driverId: z.string().trim().max(100).optional().nullable(),
    vehicleId: z.string().trim().max(100).optional().nullable(),
    kycCompleted: z.boolean().optional().default(true),
});

const createCategoryProfileSchema = z.object({
    id: z.string().trim().min(2).max(80).regex(/^[a-z0-9_-]+$/i, 'Category ID may only contain letters, numbers, _ or -').optional(),
    name: z.string().trim().min(2).max(100),
    domain: z.enum(['car', 'ambulance']).optional().default('car'),
    description: z.string().trim().max(400).optional().nullable(),
    image: safeImageDataOrPath(8_000_000).optional().nullable(),
    seats: z.union([z.number(), z.string()]).transform(v => parseInt(v, 10) || 4).pipe(z.number().int().min(1).max(60)).optional().default(4),
    bags: z.union([z.number(), z.string()]).transform(v => parseInt(v, 10) || 2).pipe(z.number().int().min(0).max(40)).optional().default(2),
    hasAc: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional().default(true),
    baseRate: z.union([z.number(), z.string()]).transform(v => Number(v) || 0).pipe(z.number().min(0).max(1000000)).optional().default(2000),
    perKmRate: z.union([z.number(), z.string()]).transform(v => Number(v) || 0).pipe(z.number().min(0).max(10000)).optional().default(40),
    serviceTags: z.union([z.array(z.string()), z.string()]).optional(),
    sortOrder: z.union([z.number(), z.string()]).transform(v => parseInt(v, 10) || 0).optional().default(0),
    isActive: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional().default(true),
    showInPublic: z.union([z.boolean(), z.number()]).transform(v => Boolean(v)).optional().default(true),
    syncPricing: z.boolean().optional().default(true),
});

const updateCategoryProfileSchema = createCategoryProfileSchema.partial();

const adminCreatePartnerProfileSchema = z.object({
    mode: z.enum(['owner_driver', 'owner', 'driver']).optional().default('owner_driver'),
    registrationCase: z.enum(['case_1', 'case_2', 'case_3']).optional(),
    serviceDomain: z.enum(['car', 'ambulance', 'both']).optional().default('car'),
    isFlashProfile: z.boolean().optional().default(true),
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(5).max(40),
    emergencyName: z.string().trim().max(120).optional().nullable(),
    emergencyPhone: z.string().trim().max(40).optional().nullable(),
    email: z.string().trim().email().max(150).optional().or(z.literal('')).nullable(),
    password: safePasswordStr.optional().or(z.literal('')).nullable(),
    licenseNumber: z.string().trim().max(80).optional().nullable(),
    licenseType: z.string().trim().max(80).optional().nullable(),
    licenseExpiry: z.string().trim().max(40).optional().nullable(),
    experienceYears: z.string().trim().max(40).optional().nullable(),
    nidNumber: z.string().trim().max(60).optional().nullable(),
    tinNumber: z.string().trim().max(60).optional().nullable(),
    permanentAddress: z.string().trim().max(400).optional().nullable(),
    presentAddress: z.string().trim().max(400).optional().nullable(),
    organizationName: z.string().trim().max(140).optional().nullable(),
    tradeLicenseNumber: z.string().trim().max(100).optional().nullable(),
    tradeLicenseExpiry: z.string().trim().max(40).optional().nullable(),
    officeAddress: z.string().trim().max(400).optional().nullable(),
    payoutMethod: z.string().trim().max(40).optional().nullable(),
    payoutAccount: z.string().trim().max(80).optional().nullable(),
    zones: z.string().trim().max(120).optional().default('Dhaka'),
    status: z.enum(['approved', 'pending']).optional().default('approved'),
    owner: z.object({
        name: z.string().trim().min(2).max(120),
        phone: z.string().trim().min(5).max(40),
        nidNumber: z.string().trim().max(60).optional().nullable(),
        tinNumber: z.string().trim().max(60).optional().nullable(),
        permanentAddress: z.string().trim().max(400).optional().nullable(),
        presentAddress: z.string().trim().max(400).optional().nullable(),
        photo: safeImageDataOrPath(8_000_000).optional().nullable(),
        nidFront: safeImageDataOrPath(8_000_000).optional().nullable(),
        nidBack: safeImageDataOrPath(8_000_000).optional().nullable(),
    }).optional().nullable(),
    documents: z.object({
        photo: safeImageDataOrPath(8_000_000).optional().nullable(),
        nidFront: safeImageDataOrPath(8_000_000).optional().nullable(),
        nidBack: safeImageDataOrPath(8_000_000).optional().nullable(),
        licensePhoto: safeImageDataOrPath(8_000_000).optional().nullable(),
        ownerPhoto: safeImageDataOrPath(8_000_000).optional().nullable(),
        ownerNidFront: safeImageDataOrPath(8_000_000).optional().nullable(),
        ownerNidBack: safeImageDataOrPath(8_000_000).optional().nullable(),
        tradeLicensePhoto: safeImageDataOrPath(8_000_000).optional().nullable(),
    }).optional().nullable(),
    vehicle: z.object({
        name: z.string().trim().min(2).max(120),
        categoryId: z.string().trim().max(100).optional().nullable(),
        category: z.string().trim().min(2).max(80).optional().nullable(),
        vehicleType: z.enum(['car', 'ambulance']).optional(),
        registration: z.string().trim().max(80).optional().nullable(),
        model: z.string().trim().max(100).optional().nullable(),
        year: z.union([z.string(), z.number()]).transform(v => String(v)).optional().nullable(),
        color: z.string().trim().max(40).optional().nullable(),
        seats: z.union([z.number(), z.string()]).transform(v => parseInt(v, 10) || 4).optional(),
        baseRate: z.union([z.number(), z.string()]).transform(v => Number(v) || 2000).optional(),
        image: safeImageDataOrPath(8_000_000).optional().nullable(),
        photos: z.array(safeImageDataOrPath(8_000_000)).optional().nullable(),
        documents: z.record(z.string(), z.any()).optional().nullable(),
    }).optional().nullable(),
});

const completeFlashProfileSchema = z.object({
    emergencyPhone: z.string().trim().min(5).max(40),
    nidNumber: z.string().trim().min(6).max(60),
    nidFront: safeImageDataOrPath(8_000_000),
    nidBack: safeImageDataOrPath(8_000_000),
    photo: safeImageDataOrPath(8_000_000).optional().nullable(),
    permanentAddress: z.string().trim().min(4).max(400),
    presentAddress: z.string().trim().min(4).max(400),
    licenseNumber: z.string().trim().max(80).optional().nullable(),
    licenseExpiry: z.string().trim().max(40).optional().nullable(),
    licensePhoto: safeImageDataOrPath(8_000_000).optional().nullable(),
    payoutMethod: z.string().trim().min(2).max(40),
    payoutAccount: z.string().trim().min(3).max(80),
    vehicleId: z.string().trim().max(100).optional().nullable(),
    vehicleCategoryId: z.string().trim().max(100).optional().nullable(),
    vehicleName: z.string().trim().max(120).optional().nullable(),
    vehicleRegistration: z.string().trim().max(80).optional().nullable(),
    vehicleImage: safeImageDataOrPath(8_000_000).optional().nullable(),
    registrationPaper: safeImageDataOrPath(8_000_000).optional().nullable(),
    fitnessCert: safeImageDataOrPath(8_000_000).optional().nullable(),
    taxToken: safeImageDataOrPath(8_000_000).optional().nullable(),
    fitnessExpiry: z.string().trim().max(40).optional().nullable(),
    taxTokenExpiry: z.string().trim().max(40).optional().nullable(),
});

const approveVehicleSchema = z.object({
    approvalStatus: z.enum(['approved', 'rejected', 'pending']),
    category: z.string().min(2).max(80).optional(),
    baseRate: z.number().min(0).max(1000000).optional(),
    approvePrimaryDriver: z.boolean().optional(),
});

const approveDriverSchema = z.object({
    approvalStatus: z.enum(['approved', 'rejected', 'pending']),
});

const approveOrganizationSchema = z.object({
    approvalStatus: z.enum(['approved', 'rejected', 'pending']),
    cascade: z.boolean().optional(),
});

// Users & Admin CRM Schemas
const payoutMethodSchema = z.object({
    type: z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9 _-]+$/, 'Payout channel type contains invalid characters'),
    account: z.string().trim().min(3).max(80),
    label: z.string().trim().max(80).optional(),
});

const updateProfileSchema = z.object({
    id: z.string().max(100).optional(),
    name: z.string().min(1).max(120).optional(),
    email: z.string().trim().email().max(150).optional().or(z.literal('')),
    username: z.string().trim().min(3).max(120).optional(),
    phone: z.string().max(40).optional(),
    zones: z.string().max(200).optional(),
    language: z.string().max(20).optional(),
    avatar: safeImageDataOrPath(4_000_000).optional().or(z.literal('')),
    payoutMethods: z.array(payoutMethodSchema).max(10).optional(),
});

const assignUserPasswordSchema = z.object({
    newPassword: safePasswordStr,
});

const customerNoteSchema = z.object({
    note: z.string().min(1).max(2000),
});

const updateUserStatusSchema = z.object({
    status: z.enum(['pending', 'approved', 'rejected', 'active', 'suspended', 'deactivated', 'Pending', 'Approved', 'Rejected']),
});

const updateUserRoleSchema = z.object({
    role: z.enum(['customer', 'owner', 'driver', 'admin']),
});

const createStaffSchema = z.object({
    name: z.string().min(2).max(120),
    email: z.string().email().max(150),
    role: z.string().min(2).max(80).refine(
        v => String(v || '').trim().toLowerCase() !== 'super admin',
        'Cannot assign Super Admin role via staff invite'
    ).optional(),
    hub: z.string().max(120).optional(),
    password: safePasswordStr.optional(),
});

const toggleStaffStatusSchema = z.object({
    status: z.enum(['Active', 'Suspended']).optional(),
});

// Drivers & Fleet Schemas
const publicDriverApplySchema = z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(5).max(40),
    email: z.string().trim().email().max(150).optional().or(z.literal('')),
    password: z.string().trim().min(6).max(100).optional().or(z.literal('')),
    licenseNumber: z.string().trim().max(80).optional(),
    nidNumber: z.string().trim().max(60).optional(),
    vehicleAssigned: z.string().trim().max(120).optional(),
    emergencyPhone: z.string().trim().max(40).optional(),
    permanentAddress: z.string().trim().max(400).optional(),
    presentAddress: z.string().trim().max(400).optional(),
    licenseExpiry: z.string().trim().max(40).optional(),
    licensePhoto: safeImageDataOrPath(8_000_000).optional(),
    nidFront: safeImageDataOrPath(8_000_000).optional(),
    nidBack: safeImageDataOrPath(8_000_000).optional(),
    photo: safeImageDataOrPath(8_000_000).optional(),
});

const registerDriverSchema = z.object({
    name: z.string().min(2).max(120),
    phone: z.string().min(5).max(40),
    licenseNumber: z.string().max(80).optional(),
    nidNumber: z.string().max(60).optional(),
    vehicleAssigned: z.string().max(120).optional(),
    rating: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().min(1).max(5)).optional(),
    status: z.enum(['available', 'on_trip', 'offline', 'suspended']).optional(),
    organizationId: z.string().max(100).optional(),
});

const updateDriverStatusSchema = z.object({
    status: z.enum(['available', 'on_trip', 'offline', 'suspended']),
});

const renewDocumentSchema = z.object({
    docType: z.string().min(2).max(80),
    expiry: z.string().min(4).max(40),
    photo: safeImageDataOrPath(8_000_000).optional(),
});

// Dispatch & Telemetry Schemas
const dispatchNearbySchema = z.object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    pickupLocation: z.string().max(300).optional(),
    category: z.string().max(100).optional(),
    limit: z.number().int().min(1).max(50).optional(),
    maxRadiusKm: z.number().min(0.5).max(1000).optional(),
});

const dispatchEstimateSchema = z.object({
    pickupLocation: z.string().min(1).max(300),
    dropoffLocation: z.string().min(1).max(300),
    pickupLat: z.union([z.number(), z.null()]).optional().refine(v => v == null || (v >= -90 && v <= 90)),
    pickupLng: z.union([z.number(), z.null()]).optional().refine(v => v == null || (v >= -180 && v <= 180)),
    dropoffLat: z.union([z.number(), z.null()]).optional().refine(v => v == null || (v >= -90 && v <= 90)),
    dropoffLng: z.union([z.number(), z.null()]).optional().refine(v => v == null || (v >= -180 && v <= 180)),
    category: z.string().max(100).optional(),
    service: z.string().max(60).optional(),
    isRoundTrip: z.boolean().optional(),
    nights: z.number().int().min(0).max(60).optional(),
    days: z.number().int().min(1).max(60).optional(),
    promoCode: z.string().max(60).optional(),
});

const telemetryPingSchema = z.object({
    vehicleId: z.string().min(1).max(100),
    lat: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().min(-90).max(90)),
    lng: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().min(-180).max(180)),
    heading: z.number().min(0).max(360).optional(),
    speed: z.number().min(0).max(300).optional(),
});

// Notifications & SMS Schemas
const createNotificationSchema = z.object({
    userId: z.string().max(100).optional(),
    title: z.string().min(1).max(200),
    message: z.string().min(1).max(2000),
    type: z.enum(['info', 'success', 'warning', 'danger', 'error']).optional(),
});

const smsDispatchSchema = z.object({
    recipient: z.string().min(3).max(80),
    recipientRole: z.string().max(40).optional(),
    message: z.string().min(1).max(1000),
    type: z.string().max(60).optional(),
    bookingId: z.string().max(100).optional().nullable(),
});

// Payment Schemas (Manual MFS/Bank Verification & Automated Gateway Checkout)
const manualPaymentSubmitSchema = z.object({
    bookingId: z.string().min(1).max(100),
    provider: z.enum(['bkash_manual', 'nagad_manual', 'rocket_manual', 'bank_manual', 'cash']),
    amount: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().nonnegative().max(10000000)).optional(),
    senderPhone: z.string().trim().max(40).optional().nullable(),
    transactionId: z.string().trim().min(3).max(100).optional().nullable(),
    proofNote: z.string().trim().max(500).optional().nullable(),
}).superRefine((val, ctx) => {
    if (val.provider !== 'cash') {
        if (!val.transactionId || val.transactionId.trim().length < 4) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['transactionId'], message: 'Transaction ID (TrxID) or Bank Reference is required (min 4 chars)' });
        }
        if (!val.senderPhone || val.senderPhone.trim().length < 6) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['senderPhone'], message: 'Sender phone number or account reference is required' });
        }
    }
});

const verifyManualPaymentSchema = z.object({
    action: z.enum(['approve', 'reject']),
    note: z.string().trim().max(500).optional().nullable(),
});

const gatewayInitSchema = z.object({
    bookingId: z.string().min(1).max(100),
    provider: z.enum(['sslcommerz', 'bkash', 'nagad']),
    amount: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().positive().max(10000000)).optional(),
    returnPage: z.enum(['checkout', 'customer-panel']).optional(),
});

const wipeOperationalDataSchema = z.object({
    confirmBackupAck: z.literal(true),
    currentPassword: z.string().min(1).max(100),
    confirmPhrase: z.string().trim().min(1).max(50),
    stepToken: z.literal('STEP4_CONFIRMED'),
});

const factoryResetChallengeSchema = z.object({
    scope: z.enum(['operational', 'factory_reset']).optional().default('operational'),
    currentPassword: z.string().min(1).max(120),
});

const factoryResetExecuteSchema = z.object({
    scope: z.enum(['operational', 'factory_reset']).optional().default('operational'),
    challengeId: z.string().trim().min(8).max(120),
    challengeCode: z.string().trim().min(4).max(32),
    currentPassword: z.string().min(1).max(120),
    confirmPhrase: z.string().trim().min(1).max(60),
    confirmBackupAck: z.literal(true),
    emailOtp: z.string().trim().max(20).optional().nullable(),
});

const trashEntityTypeEnum = z.enum([
    'booking', 'vehicle', 'driver', 'organization', 'user',
    'payment', 'voucher', 'poster', 'review', 'notification', 'analytics_session'
]);

const trashBulkActionSchema = z.object({
    items: z.array(z.object({
        entityType: trashEntityTypeEnum,
        id: z.string().trim().min(1).max(160),
    })).min(1).max(200).optional(),
    entityType: trashEntityTypeEnum.optional(),
    ids: z.array(z.string().trim().min(1).max(160)).min(1).max(200).optional(),
}).superRefine((val, ctx) => {
    const hasItems = Array.isArray(val.items) && val.items.length > 0;
    const hasLegacy = Boolean(val.entityType && Array.isArray(val.ids) && val.ids.length > 0);
    if (!hasItems && !hasLegacy) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['items'],
            message: 'Provide at least one item reference in items or entityType + ids'
        });
    }
});

const trashEmptySchema = z.object({
    entityType: trashEntityTypeEnum.optional(),
});

const uploadRestoreSchema = z.object({
    fileName: z.string().min(1).max(200),
    fileBase64: z.string().min(16).max(30_000_000),
});

const voucherCreateSchema = z.object({
    code: z.string().trim().min(3).max(32).regex(/^[A-Za-z0-9_-]+$/, 'Code may only contain letters, numbers, underscores, or hyphens'),
    title: z.string().trim().min(2).max(120),
    description: z.string().trim().max(400).optional().nullable(),
    badgeText: z.string().trim().max(40).optional().nullable(),
    discountType: z.enum(['pct', 'flat']),
    discountValue: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().positive().max(100000)),
    maxDiscount: z.union([z.number(), z.string(), z.null()]).transform(v => (v === null || v === undefined || v === '' ? 0 : Number(v))).pipe(z.number().min(0).max(100000)).optional(),
    minFare: z.union([z.number(), z.string(), z.null()]).transform(v => (v === null || v === undefined || v === '' ? 0 : Number(v))).pipe(z.number().min(0).max(1000000)).optional(),
    applicableServices: z.union([z.array(z.string()), z.string()]).optional(),
    applicableService: z.string().max(60).optional().nullable(),
    firstRideOnly: z.boolean().optional(),
    usageLimitTotal: z.union([z.number(), z.string(), z.null()]).transform(v => parseInt(v, 10) || 0).pipe(z.number().int().min(0).max(1000000)).optional(),
    usageLimitPerUser: z.union([z.number(), z.string(), z.null()]).transform(v => parseInt(v, 10) || 0).pipe(z.number().int().min(0).max(1000)).optional(),
    maxUsesTotal: z.union([z.number(), z.string(), z.null()]).transform(v => parseInt(v, 10) || 0).pipe(z.number().int().min(0).max(1000000)).optional(),
    maxUsesPerUser: z.union([z.number(), z.string(), z.null()]).transform(v => parseInt(v, 10) || 0).pipe(z.number().int().min(0).max(1000)).optional(),
    startsAt: z.string().max(40).optional().nullable(),
    expiresAt: z.string().max(40).optional().nullable(),
    isActive: z.boolean().optional(),
    isPublicInHub: z.boolean().optional(),
});

const voucherUpdateSchema = voucherCreateSchema.partial();

const voucherValidateSchema = z.object({
    code: z.string().trim().min(1).max(40),
    service: z.string().trim().max(60).optional(),
    amount: z.union([z.number(), z.string()]).transform(v => Number(v) || 0).pipe(z.number().min(0).max(10000000)).optional(),
});

const toggleVoucherSchema = z.object({
    isActive: z.boolean().optional()
}).optional().default({});

const createReviewSchema = z.object({
    bookingId: z.string().min(1).max(100).optional(),
    customerId: z.string().max(100).optional(),
    rating: z.union([z.number(), z.string()]).transform(v => Number(v)).pipe(z.number().min(1).max(5)),
    sentiment: z.string().max(60).optional(),
    category: z.string().max(80).optional(),
    comment: z.string().max(2000).optional(),
    text: z.string().max(2000).optional(),
    userFeeling: z.string().max(2000).optional(),
    vehicle: z.string().max(120).optional(),
    driverName: z.string().max(120).optional(),
    customerName: z.string().max(120).optional(),
    tags: z.array(z.string().max(60)).max(20).optional(),
});

const respondReviewSchema = z.object({
    adminResponse: z.string().min(1).max(2000),
    actionTaken: z.string().max(500).optional(),
    status: z.enum(['open', 'in_progress', 'resolved', 'escalated', 'Open', 'Resolved']).optional()
});

const createPlanSchema = z.object({
    name: z.string().trim().min(2).max(120),
    price: z.union([z.string(), z.number()]).transform(v => String(v)).pipe(z.string().min(1).max(60)),
    duration: z.string().max(60).optional(),
    carLimit: z.string().max(60).optional(),
    limit: z.string().max(60).optional(),
    priority: z.string().max(60).optional(),
    status: z.enum(['Active', 'Inactive', 'Paused']).optional(),
});

const updatePlanSchema = createPlanSchema.partial();

const markPaidSchema = z.object({
    method: z.string().max(60).optional(),
    reference: z.string().max(120).optional(),
});

const analyticsEventItemSchema = z.object({
    page: z.string().trim().min(1).max(120),
    section: z.string().trim().min(1).max(120),
    stage: z.enum([
        'visit',
        'explore',
        'car_select',
        'checkout_start',
        'checkout_details',
        'checkout_payment',
        'auth_gate',
        'order_placed'
    ]).optional().default('visit'),
    eventType: z.enum([
        'page_view',
        'section_focus',
        'field_blur',
        'step_advance',
        'auth_gate_open',
        'error',
        'exit',
        'conversion',
        'account_created'
    ]).optional().default('page_view'),
    label: z.string().max(240).optional(),
    metadata: z.record(z.string(), z.unknown()).optional()
});

const analyticsTrackSchema = z.object({
    sessionId: z.string().trim().min(6).max(80),
    page: z.string().trim().max(120).optional(),
    section: z.string().trim().max(120).optional(),
    stage: z.enum([
        'visit',
        'explore',
        'car_select',
        'checkout_start',
        'checkout_details',
        'checkout_payment',
        'auth_gate',
        'order_placed'
    ]).optional(),
    eventType: z.enum([
        'page_view',
        'section_focus',
        'field_blur',
        'step_advance',
        'auth_gate_open',
        'error',
        'exit',
        'conversion',
        'account_created'
    ]).optional(),
    label: z.string().max(240).optional(),
    leadName: z.string().max(120).optional(),
    leadPhone: z.string().max(40).optional(),
    leadEmail: z.string().max(120).optional(),
    serviceInterest: z.string().max(120).optional(),
    vehicleInterest: z.string().max(160).optional(),
    pickupInterest: z.string().max(240).optional(),
    dropoffInterest: z.string().max(240).optional(),
    estimatedFare: z.string().max(80).optional(),
    lastError: z.string().max(300).optional(),
    deviceType: z.enum(['mobile', 'tablet', 'desktop']).optional(),
    referrer: z.string().max(300).optional(),
    durationSeconds: z.number().int().min(0).max(86400).optional(),
    bookingId: z.string().max(80).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    events: z.array(analyticsEventItemSchema).max(25).optional()
});

const analyticsOutreachSchema = z.object({
    outreachStatus: z.enum(['uncontacted', 'contacted', 'follow_up_needed', 'recovered', 'lost']).optional(),
    dropReason: z.string().max(200).optional(),
    adminNote: z.string().max(1000).optional()
});

const analyticsContactCustomerSchema = z.object({
    channel: z.enum(['sms', 'email', 'notification', 'note']),
    message: z.string().trim().min(2).max(1000),
    subject: z.string().trim().max(160).optional(),
    sessionId: z.string().max(80).optional(),
    dropReason: z.string().max(200).optional(),
    outreachStatus: z.enum(['uncontacted', 'contacted', 'follow_up_needed', 'recovered', 'lost']).optional()
});

const safePosterImage = z.string().trim().min(1).max(8_000_000).refine(
    v => !/^data:image\/svg\+xml/i.test(v),
    'SVG poster uploads are not permitted for security reasons'
);

const customerPosterCreateSchema = z.object({
    title: z.string().trim().min(2).max(120),
    subtitle: z.string().trim().max(220).optional().default(''),
    badge: z.string().trim().max(40).optional().default('PROMO'),
    imageDataUrl: safePosterImage.optional(),
    imageUrl: safePosterImage.optional(),
    actionType: z.enum(['service', 'tab', 'url']).optional().default('service'),
    actionValue: z.string().trim().min(1).max(500).refine(
        v => !/^\s*javascript:/i.test(v) && !/^\s*data:/i.test(v),
        'Unsafe poster action URL'
    ),
    sortOrder: z.number().int().min(0).max(999).optional().default(0),
    isActive: z.boolean().optional().default(true)
}).refine(d => Boolean(d.imageDataUrl || d.imageUrl), {
    message: 'Poster image (uploaded file or URL) is required'
});

const customerPosterUpdateSchema = z.object({
    title: z.string().trim().min(2).max(120).optional(),
    subtitle: z.string().trim().max(220).optional(),
    badge: z.string().trim().max(40).optional(),
    imageDataUrl: safePosterImage.optional(),
    imageUrl: safePosterImage.optional(),
    actionType: z.enum(['service', 'tab', 'url']).optional(),
    actionValue: z.string().trim().min(1).max(500).refine(
        v => !/^\s*javascript:/i.test(v) && !/^\s*data:/i.test(v),
        'Unsafe poster action URL'
    ).optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    isActive: z.boolean().optional()
});

const requestLoginCodeSchema = z.object({
    identifier: z.string().trim().min(3, 'Enter your email or username')
});

const verifyLoginCodeSchema = z.object({
    identifier: z.string().trim().min(3),
    code: z.string().trim().regex(/^\d{6}$/, 'Enter the exact 6-digit login code')
});

const emailEngineConfigSchema = z.object({
    enabled: z.boolean().optional(),
    loginCodeEnabled: z.boolean().optional(),
    requireLoginCodeGate: z.boolean().optional(),
    welcomeEmailEnabled: z.boolean().optional(),
    passwordResetEmailEnabled: z.boolean().optional(),
    marketingAutoEnabled: z.boolean().optional(),
    marketingIntervalDays: z.number().int().min(1).max(365).optional(),
    marketingTemplateId: z.string().trim().min(1).max(60).optional(),
    marketingAudience: z.enum(['all', 'customer', 'partner']).optional(),
    brandName: z.string().trim().min(2).max(100).optional(),
    senderName: z.string().trim().min(2).max(100).optional(),
    senderEmail: z.string().trim().max(160).optional(),
    smtpHost: z.string().trim().max(160).optional(),
    smtpPort: z.number().int().min(1).max(65535).optional(),
    smtpSecure: z.boolean().optional(),
    smtpUser: z.string().trim().max(160).optional(),
    smtpPass: z.string().max(300).optional(),
    clearSmtpOverride: z.boolean().optional()
});

const emailTemplateUpdateSchema = z.object({
    name: z.string().trim().min(2).max(120).optional(),
    designStyle: z.enum(['noir_luxury', 'editorial_pastel', 'security_vault']).optional(),
    subject: z.string().trim().min(2).max(200).optional(),
    preheader: z.string().trim().max(260).optional(),
    badgeText: z.string().trim().max(80).optional(),
    headline: z.string().trim().min(2).max(200).optional(),
    subheadline: z.string().trim().max(300).optional(),
    bodyText: z.string().trim().max(3000).optional(),
    promoCode: z.string().trim().max(40).optional(),
    ctaText: z.string().trim().max(80).optional(),
    ctaUrl: z.string().trim().max(500).optional(),
    heroImageUrl: z.string().trim().max(1000).optional(),
    accentColor: z.string().trim().regex(/^#[0-9a-f]{3,8}$/i).optional(),
    isEnabled: z.boolean().optional(),
    customBlocksJson: z.string().max(20000).optional(),
    customHtml: z.string().max(60000).optional()
});

const emailTestSendSchema = z.object({
    templateId: z.string().trim().min(1).max(60),
    to: z.string().trim().email('Valid destination email is required'),
    variables: z.record(z.any()).optional()
});

const emailCampaignLaunchSchema = z.object({
    templateId: z.string().trim().min(1).max(60).optional(),
    audience: z.enum(['all', 'customer', 'partner']).optional(),
    mode: z.enum(['broadcast_now', 'due_only']).optional()
});

const adsConfigSchema = z.object({
    googleAdsEnabled: z.boolean().optional(),
    googleAdsConversionId: z.string().trim().max(80).refine(v => !v || /^AW-[A-Z0-9_-]{4,40}$/i.test(v), 'Google Ads Conversion ID must start with AW-').optional(),
    googleAdsPurchaseLabel: z.string().trim().max(80).optional(),
    googleAdsLeadLabel: z.string().trim().max(80).optional(),
    googleAdsSignUpLabel: z.string().trim().max(80).optional(),
    ga4MeasurementId: z.string().trim().max(80).refine(v => !v || /^G-[A-Z0-9_-]{4,40}$/i.test(v), 'GA4 Measurement ID must start with G-').optional(),
    gtmContainerId: z.string().trim().max(80).refine(v => !v || /^GTM-[A-Z0-9_-]{4,40}$/i.test(v), 'GTM Container ID must start with GTM-').optional(),
    googleSiteVerification: z.string().trim().max(200).optional(),
    googleAdsCustomerId: z.string().trim().max(60).optional(),
    googleAdsLoginCustomerId: z.string().trim().max(60).optional(),
    googleAdsOfflineSyncEnabled: z.boolean().optional(),
    googleAdsDeveloperToken: z.string().max(400).optional(),
    googleAdsClientId: z.string().max(400).optional(),
    googleAdsClientSecret: z.string().max(400).optional(),
    googleAdsRefreshToken: z.string().max(800).optional(),
    metaPixelEnabled: z.boolean().optional(),
    metaPixelId: z.string().trim().max(40).refine(v => !v || /^\d{10,22}$/.test(v), 'Meta Pixel ID must be a numeric 10-22 digit ID').optional(),
    metaDomainVerification: z.string().trim().max(200).optional(),
    metaFixedEvents: z.object({
        pageView: z.boolean().optional(),
        viewContent: z.boolean().optional(),
        initiateCheckout: z.boolean().optional(),
        lead: z.boolean().optional(),
        purchase: z.boolean().optional()
    }).optional(),
    metaAdAccountId: z.string().trim().max(80).optional(),
    metaBusinessId: z.string().trim().max(80).optional(),
    metaCatalogId: z.string().trim().max(80).optional(),
    metaCapiEnabled: z.boolean().optional(),
    metaAppId: z.string().max(200).optional(),
    metaAppSecret: z.string().max(400).optional(),
    metaAccessToken: z.string().max(1200).optional(),
    metaTestEventCode: z.string().max(120).optional(),
    clearSecretFields: z.array(z.string().max(60)).max(20).optional()
});

const exportZipSchema = z.object({
    scope: z.enum(['all', 'drivers', 'owners', 'custom', 'lookup']),
    zipPassword: z.string()
        .refine(v => v.trim().length >= 4 && !/[\r\n\0]/.test(v), 'ZIP password must be at least 4 characters without line breaks')
        .refine(v => Buffer.byteLength(v, 'utf8') <= 64, 'ZIP password must not exceed 64 bytes'),
    encryptionMethod: z.enum(['zip20', 'aes256']).default('zip20'),
    driverIds: z.array(z.string().trim().min(1).max(120)).max(500).optional(),
    ownerIds: z.array(z.string().trim().min(1).max(120)).max(500).optional(),
    lookupQuery: z.string().trim().max(120).optional()
}).superRefine((data, ctx) => {
    if (data.scope === 'custom') {
        const dCount = Array.isArray(data.driverIds) ? data.driverIds.length : 0;
        const oCount = Array.isArray(data.ownerIds) ? data.ownerIds.length : 0;
        if (dCount === 0 && oCount === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['driverIds'],
                message: 'Select at least one Driver or Owner for custom export'
            });
        }
    }
    if (data.scope === 'lookup' && (!data.lookupQuery || data.lookupQuery.trim().length < 2)) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['lookupQuery'],
            message: 'Enter a valid Driver ID or Phone Number to search and export'
        });
    }
});

module.exports = {
    validate,
    loginSchema,
    registerSchema,
    changePasswordSchema,
    forgotPasswordSchema,
    createBookingSchema,
    updateBookingStatusSchema,
    quoteBookingSchema,
    assignBookingSchema,
    swapDriverSchema,
    confirmQuoteSchema,
    calculatePricingSchema,
    staffRegisterSchema,
    ownerAddVehicleSchema,
    approveVehicleSchema,
    approveDriverSchema,
    approveOrganizationSchema,
    createCarSchema,
    updateCarSchema,
    adminVerifyFlashSchema,
    createCategoryProfileSchema,
    updateCategoryProfileSchema,
    adminCreatePartnerProfileSchema,
    completeFlashProfileSchema,
    updateProfileSchema,
    payoutMethodSchema,
    customerNoteSchema,
    updateUserStatusSchema,
    updateUserRoleSchema,
    assignUserPasswordSchema,
    createStaffSchema,
    toggleStaffStatusSchema,
    publicDriverApplySchema,
    registerDriverSchema,
    updateDriverStatusSchema,
    renewDocumentSchema,
    dispatchNearbySchema,
    dispatchEstimateSchema,
    telemetryPingSchema,
    createNotificationSchema,
    smsDispatchSchema,
    manualPaymentSubmitSchema,
    verifyManualPaymentSchema,
    gatewayInitSchema,
    verifyEmailSchema,
    resendVerificationSchema,
    resetPasswordSchema,
    googleAuthSchema,
    wipeOperationalDataSchema,
    factoryResetChallengeSchema,
    factoryResetExecuteSchema,
    trashEntityTypeEnum,
    trashBulkActionSchema,
    trashEmptySchema,
    uploadRestoreSchema,
    voucherCreateSchema,
    voucherUpdateSchema,
    voucherValidateSchema,
    toggleVoucherSchema,
    createReviewSchema,
    respondReviewSchema,
    createPlanSchema,
    updatePlanSchema,
    markPaidSchema,
    analyticsTrackSchema,
    analyticsOutreachSchema,
    analyticsContactCustomerSchema,
    customerPosterCreateSchema,
    customerPosterUpdateSchema,
    requestLoginCodeSchema,
    verifyLoginCodeSchema,
    emailEngineConfigSchema,
    emailTemplateUpdateSchema,
    emailTestSendSchema,
    emailCampaignLaunchSchema,
    adsConfigSchema,
    exportZipSchema
};
