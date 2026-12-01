import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiResponse } from "../utils/ApiResponse.js";
import { City } from "../models/city.model.js";
import { Property } from "../models/property.model.js";
import { Project } from "../models/project.model.js";
import { ServiceSubcategory } from "../models/serviceSubcategory.model.js";
import { Blog } from "../models/blog.model.js";

function getSearchNoun(propertyType, sectorType) {
    if (propertyType === "Apartment") return "flats";
    if (propertyType) {
        return String(propertyType)
            .toLowerCase()
            .trim()
            .replace(/[^a-z0-9\s-]/g, "")
            .replace(/\s+/g, "-");
    }
    if (sectorType === "Commercial") return "commercial-properties";
    return "properties";
}

// @desc    Get lightweight SEO sitemap dataset (active public entities only)
// @route   GET /api/v1/sitemap
// @access  Public
const getSitemapData = asyncHandler(async (req, res) => {
    const [cities, properties, projects, subcategories, blogs] = await Promise.all([
        City.find({ active: true }).select("slug updatedAt").lean(),
        Property.find({ active: true, status: { $in: ["Approved", null] } })
            .populate([
                { path: "city", select: "slug active" },
                { path: "locality", select: "slug active" },
            ])
            .select("slug listingType sectorType bhk propertyType city locality updatedAt")
            .lean(),
        Project.find({ active: true }).select("slug updatedAt").lean(),
        ServiceSubcategory.find({ active: true })
            .populate("availableCities", "slug active")
            .select("slug availableCities updatedAt")
            .lean(),
        Blog.find({ status: "published", active: true })
            .select("slug updatedAt")
            .lean(),
    ]);

    const activeCities = cities
        .filter((c) => Boolean(c?.slug))
        .map((c) => ({ slug: c.slug, updatedAt: c.updatedAt }));

    const activeCitySlugs = activeCities.map((c) => c.slug);

    const formattedProperties = properties
        .filter((p) => Boolean(p?.slug))
        .map((p) => ({
            slug: p.slug,
            listingType: p.listingType || "Sale",
            bhk: p.bhk || null,
            propertyType: p.propertyType || "",
            localitySlug: p.locality?.slug || "",
            citySlug: p.city?.slug || "",
            updatedAt: p.updatedAt,
        }));

    // Build deduplicated programmatic search URLs ONLY for combinations backed by active approved properties
    const searchPathMap = new Map();
    const recordSearchPath = (path, updatedAt) => {
        const prev = searchPathMap.get(path);
        const ts = updatedAt ? new Date(updatedAt).getTime() : Date.now();
        if (!prev || ts > prev) {
            searchPathMap.set(path, ts);
        }
    };

    for (const p of properties) {
        const cSlug = p.city?.slug;
        if (!cSlug) continue;
        const lSlug = p.locality?.slug || "";
        const modeSlug = String(p.listingType || "Sale").toLowerCase() === "rent" ? "rent" : "sale";
        const noun = getSearchNoun(p.propertyType, p.sectorType);
        const bhkNum = p.bhk ? parseInt(p.bhk, 10) : null;

        // 1. Locality + City page (e.g., /sale/properties-for-sale-in-sector-62-noida)
        if (lSlug) {
            recordSearchPath(
                `/${modeSlug}/properties-for-${modeSlug}-in-${lSlug}-${cSlug}`,
                p.updatedAt
            );
        }

        // 2. PropertyType + City page (e.g., /rent/flats-for-rent-in-gurgaon)
        if (noun !== "properties") {
            recordSearchPath(
                `/${modeSlug}/${noun}-for-${modeSlug}-in-${cSlug}`,
                p.updatedAt
            );
        }

        // 3. BHK + City & BHK + Locality + City pages (e.g., /sale/2-bhk-flats-for-sale-in-sector-62-noida)
        if (bhkNum && bhkNum > 0) {
            recordSearchPath(
                `/${modeSlug}/${bhkNum}-bhk-${noun}-for-${modeSlug}-in-${cSlug}`,
                p.updatedAt
            );
            if (lSlug) {
                recordSearchPath(
                    `/${modeSlug}/${bhkNum}-bhk-${noun}-for-${modeSlug}-in-${lSlug}-${cSlug}`,
                    p.updatedAt
                );
            }
        }
    }

    const searchRoutes = Array.from(searchPathMap.entries()).map(([path, ts]) => ({
        path,
        updatedAt: new Date(ts).toISOString(),
    }));

    const formattedProjects = projects
        .filter((p) => Boolean(p?.slug))
        .map((p) => ({
            slug: p.slug,
            updatedAt: p.updatedAt,
        }));

    // Build only valid subcategory x city combinations (honoring availableCities when set)
    const serviceRoutes = [];
    for (const sub of subcategories) {
        if (!sub?.slug) continue;
        const explicitCities = Array.isArray(sub.availableCities)
            ? sub.availableCities.filter((c) => c?.active !== false && c?.slug).map((c) => c.slug)
            : [];
        const targetCitySlugs = explicitCities.length > 0 ? explicitCities : activeCitySlugs;

        for (const cSlug of targetCitySlugs) {
            serviceRoutes.push({
                slug: `${sub.slug}-in-${cSlug}`,
                updatedAt: sub.updatedAt,
            });
        }
    }

    const formattedBlogs = blogs
        .filter((b) => Boolean(b?.slug))
        .map((b) => ({
            slug: b.slug,
            updatedAt: b.updatedAt,
        }));

    return res.status(200).json(
        new ApiResponse(
            200,
            {
                cities: activeCities,
                properties: formattedProperties,
                projects: formattedProjects,
                serviceRoutes,
                searchRoutes,
                blogs: formattedBlogs,
            },
            "Sitemap data fetched successfully"
        )
    );
});

export { getSitemapData };
