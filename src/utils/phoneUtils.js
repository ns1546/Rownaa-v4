function normalizePhoneTail(rawPhone) {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length < 6) return null;
    if (digits.startsWith('880') && digits.length >= 13) return `0${digits.slice(3)}`;
    if (digits.startsWith('1') && digits.length === 10) return `0${digits}`;
    return digits;
}

function buildPhoneVariants(rawPhone) {
    const trimmed = String(rawPhone || '').trim();
    if (!trimmed) return [];
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length < 6) return [];
    const variants = new Set([trimmed, digits]);
    if (digits.startsWith('880') && digits.length >= 13) {
        const local = `0${digits.slice(3)}`;
        variants.add(local);
        variants.add(`+${digits}`);
        variants.add(`+880${digits.slice(3)}`);
    } else if (digits.startsWith('01') && digits.length === 11) {
        variants.add(`880${digits.slice(1)}`);
        variants.add(`+880${digits.slice(1)}`);
    } else if (digits.startsWith('1') && digits.length === 10) {
        const local = `0${digits}`;
        variants.add(local);
        variants.add(`880${digits}`);
        variants.add(`+880${digits}`);
    }
    return [...variants];
}

module.exports = {
    normalizePhoneTail,
    buildPhoneVariants
};
