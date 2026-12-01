scale_xy = panel_thickness / base_thickness;
skin = min(panel_thickness / 2, max(0.4, 0.2 * panel_thickness));
rib = max(0.8, 0.4 * panel_thickness);
border = max(1.2, 1.5 * rib);
core_depth = panel_thickness - 2 * skin;
profile_lift = max([for (p = tip_profile) abs(p[1])]) * scale_xy;

module wall(length, thickness, height) {
    translate([0, -thickness / 2, 0]) cube([length, thickness, height]);
}

module hex_ring(radius) {
    difference() {
        circle(r = radius, $fn = 6);
        circle(r = max(0.01, radius - rib), $fn = 6);
    }
}

module honeycomb_grid(length) {
    inside_height = panel_height - 2 * border;
    count = max(1, round(inside_height / (sqrt(3) * 6)));
    vertical_step = inside_height / count;
    radius = vertical_step / sqrt(3);
    horizontal_step = 1.5 * radius;
    intersection() {
        translate([border - 0.04, border - 0.04])
            square([length - 2 * border + 0.08, inside_height + 0.08]);
        offset(delta = 0.04) union() {
            for (column = [-1 : ceil(length / horizontal_step) + 2], row = [-1 : count + 2])
                translate([border + column * horizontal_step,
                    border + row * vertical_step + (column % 2 == 0 ? 0 : vertical_step / 2)])
                    hex_ring(radius);
        }
    }
}

module hollow_ribs(length, depth) {
    inside_length = length - 2 * border;
    amount = floor(inside_length / 16);
    if (amount > 0) for (index = [1 : amount])
        translate([border + index * inside_length / (amount + 1), -depth / 2, border - 0.04])
            cube([rib, depth, panel_height - 2 * border + 0.08]);
}

module wall_body(length) {
    if (panel_structure == "solid" || core_depth <= 0 ||
        min(length, panel_height) <= 2 * border + rib) {
        wall(length, panel_thickness, panel_height);
    } else {
        depth = core_depth + 0.08;
        translate([0, -(panel_thickness - skin) / 2, 0]) wall(length, skin, panel_height);
        translate([0, (panel_thickness - skin) / 2, 0]) wall(length, skin, panel_height);
        wall(length, panel_thickness, border);
        translate([0, 0, panel_height - border]) wall(length, panel_thickness, border);
        wall(border, panel_thickness, panel_height);
        translate([length - border, 0, 0]) wall(border, panel_thickness, panel_height);
        if (panel_structure == "honeycomb")
            translate([0, depth / 2, 0]) rotate([90, 0, 0])
                linear_extrude(depth) honeycomb_grid(length);
        else hollow_ribs(length, depth);
    }
}

module profile(points) {
    linear_extrude(panel_height) scale([scale_xy, scale_xy]) polygon(points);
}

// Folga por lado entre a ponta da divisória e a ranhura do conector.
fit = min(max(0, connector_clearance), 0.3 * panel_thickness);
// Comprimento da ponta que fica dentro do braço do conector (inclui margem).
fit_reach = (connector_arm - socket_inset) * scale_xy + 0.4;

// Ponta encaixada: perfil e pescoço até sair do braço, recuados `fit` em todo o contorno.
module fitted_tip(reach) {
    linear_extrude(panel_height) offset(delta = -fit) union() {
        scale([scale_xy, scale_xy]) polygon(tip_profile);
        translate([tip_depth * scale_xy - 0.08, -panel_thickness / 2])
            square([reach + fit - tip_depth * scale_xy + 0.08, panel_thickness]);
    }
}

// Pontas: 0 livre, 1 conector, 2 sapata de parede.
function end_inset(kind) = kind == 2 ? wall_inset : kind == 1 ? socket_inset * scale_xy : 0;

module panel_shape(length, connected_start, connected_end) {
    begin = end_inset(connected_start);
    end = length - end_inset(connected_end);
    tip = tip_depth * scale_xy;
    reach = max(tip, min(fit_reach, (end - begin) / 2));
    fitted_start = connected_start && fit > 0;
    fitted_end = connected_end && fit > 0;
    first = begin + (fitted_start ? reach : tip) - 0.08;
    last = end - (fitted_end ? reach : tip) + 0.08;
    if (last > first) translate([first, 0, 0]) wall_body(last - first);
    if (fitted_start) translate([begin, 0, 0]) fitted_tip(reach);
    else translate([begin, 0, 0]) profile(tip_profile);
    if (fitted_end) translate([end, 0, 0]) rotate([0, 0, 180]) fitted_tip(reach);
    else translate([end, 0, 0]) rotate([0, 0, 180]) profile(tip_profile);
}

module engraving(label, x) {
    size = max(2, min(5, panel_height * 0.12));
    depth = min(0.30, panel_structure == "solid" ? 0.20 * panel_thickness : 0.55 * skin);
    multmatrix([[1,0,0,x], [0,0,1,-panel_thickness/2-0.01], [0,1,0,2], [0,0,0,1]])
        linear_extrude(depth + 0.02)
            text(label, size=size, halign="center", valign="bottom", font="Liberation Sans:style=Bold");
}

module panel_model(row) {
    angle = atan2(row[3] - row[1], row[2] - row[0]);
    translate([row[0], row[1], 0]) rotate([0, 0, angle]) difference() {
        panel_shape(row[4], row[5], row[6]);
        if (row[4] > 2) engraving(row[7], row[4] / 2);
    }
}

// Janela de um segmento no plano XZ, extrudida através da espessura.
// `left` e `right` são listas [x em z=0, x a meia altura, x em z=altura].
// Fronteira do corte em x = corte + chevron(z): -reach a meia altura, +reach em baixo e em cima.
function chevron(cut, reach, shift) = [cut + reach + shift, cut - reach + shift, cut + reach + shift];

module piece_window(left, right) {
    mid = panel_height / 2;
    rotate([90, 0, 0]) linear_extrude(max(40, 4 * panel_thickness), center = true)
        polygon([[left[0], -1], [left[0], 0], [left[1], mid], [left[2], panel_height], [left[2], panel_height + 1],
                 [right[2], panel_height + 1], [right[2], panel_height], [right[1], mid], [right[0], 0], [right[0], -1]]);
}

module panel_piece(length, first_connected, last_connected, start, end, index, count, label) {
    if (count == 1) panel_model([0, 0, length, 0, length, first_connected, last_connected, label]);
    else {
        // Emenda em chevron na vista lateral: o segmento seguinte entra com uma língua em cunha
        // a meia altura e o anterior abraça-a por cima e por baixo. Todas as faces ficam a
        // pelo menos 45°, por isso a emenda imprime sem suportes e trava nos dois sentidos em Z.
        first = index == 0;
        last = index == count - 1;
        clearance = max(0.12, connector_clearance);
        reach = min(joint_length, panel_height / 4);
        difference() {
            intersection() {
                panel_shape(length, first_connected, last_connected);
                piece_window(first ? [-1, -1, -1] : chevron(start, reach, clearance / 2),
                             last ? [length + 1, length + 1, length + 1] : chevron(end, reach, -clearance / 2));
            }
            engraving(label, (start + end) / 2);
        }
    }
}

module connector_model(row) {
    translate([row[0], row[1], 0]) rotate([0, 0, row[3]])
        profile(row[2] == "L" ? l_profile : row[2] == "T" ? t_profile : x_profile);
}

// Sapata de parede. Referencial local: parede em x = 0, divisória a sair em +x.
module wall_spring_leaf(half) {
    back = wall_inset - wall_plate;
    sag = back + wall_preload;
    radius = (half * half + sag * sag) / (2 * sag);
    if (sag > wall_leaf) intersection() {
        translate([radius - wall_preload, 0]) difference() {
            circle(r = radius, $fa = 1, $fs = 0.3);
            circle(r = radius - wall_leaf, $fa = 1, $fs = 0.3);
        }
        translate([-wall_preload - 1, -half]) square([back + wall_preload + 1.5, 2 * half]);
    }
}

module wall_profile(half) {
    tip = tip_depth * scale_xy;
    boss_half = 3.1 * scale_xy + wall_boss_wall;
    boss_start = wall_inset - wall_plate / 2;
    boss_end = wall_inset + tip + wall_collar;
    difference() {
        union() {
            translate([wall_inset - wall_plate, -half]) square([wall_plate, 2 * half]);
            translate([boss_start, -boss_half]) offset(r = 0.6) offset(delta = -0.6)
                square([boss_end - boss_start, 2 * boss_half]);
            if (wall_spring) wall_spring_leaf(half);
        }
        // Cavidade com a forma nominal da ponta: a ponta encaixada recua `fit`, que fica como folga.
        translate([wall_inset, 0]) union() {
            scale([scale_xy, scale_xy]) polygon(tip_profile);
            translate([tip - 0.08, -panel_thickness / 2]) square([boss_end, panel_thickness]);
        }
    }
}

module wall_model(row) {
    translate([row[0], row[1], 0]) rotate([0, 0, row[2]]) linear_extrude(panel_height) wall_profile(row[3]);
}

module offset_model(row) {
    a = row[0];
    b = row[1];
    connector_model(a);
    connector_model(b);
    dx = b[0] - a[0];
    dy = b[1] - a[1];
    translate([a[0], a[1], 0]) rotate([0, 0, atan2(dy, dx)])
        wall(norm([dx, dy]), panel_thickness, panel_height);
}

module scene(mode) {
    raised = mode == "exploded";
    flat = mode == "flat";
    if (len(panels)) for (i = [0 : len(panels) - 1]) {
        p = panels[i];
        color([0.94, 0.95, 0.93])
            if (flat) panel_model([0, i * 12, p[4], i * 12, p[4], p[5], p[6], p[7]]);
            else translate([0, 0, raised ? (i % 3) * 22 : 0]) panel_model(p);
    }
    if (len(connectors)) for (i = [0 : len(connectors) - 1]) {
        c = connectors[i];
        color([0.10, 0.35, 0.27])
            if (flat) connector_model([(i % 8) * 30, -40 - floor(i / 8) * 30, c[2], c[3]]);
            else translate([0, 0, raised ? (i % 3 + 1) * 22 : 0]) connector_model(c);
    }
    if (len(walls)) for (i = [0 : len(walls) - 1]) {
        w = walls[i];
        color([0.10, 0.35, 0.27])
            if (flat) translate([(i % 8) * 30, -130 - floor(i / 8) * 30, 0]) wall_model([0, 0, 0, w[3]]);
            else translate([0, 0, raised ? (i % 3 + 1) * 22 : 0]) wall_model(w);
    }
    if (len(offsets)) for (i = [0 : len(offsets) - 1]) {
        a = offsets[i][0];
        color([0.10, 0.35, 0.27])
            translate(flat ? [(i % 6) * 45 - a[0], -90 - floor(i / 6) * 40 - a[1], 0] :
                [0, 0, raised ? (i % 3 + 1) * 22 : 0]) offset_model(offsets[i]);
    }
}

if (render_mode == "assembly" || render_mode == "exploded" || render_mode == "flat") scene(render_mode);
else if (render_mode == "panel" && len(panels)) panel_model(panels[max(0, min(panel_index, len(panels) - 1))]);
else if (render_mode == "connector" && len(connectors)) connector_model(connectors[max(0, min(connector_index, len(connectors) - 1))]);
else if (render_mode == "offset") {
    if (len(offsets)) offset_model(offsets[max(0, min(offset_index, len(offsets) - 1))]);
    else echo("O projeto não tem conectores compostos.");
}
