import { useState } from "react";
import { Outlet, NavLink, useNavigate } from "react-router-dom";
import { AppBar, Box, Button, Divider, Drawer, IconButton, List, ListItemButton, ListItemText, Toolbar, Typography } from "@mui/material";
import MenuOutlinedIcon from "@mui/icons-material/MenuOutlined";
import { hasAccess, roleLabels, useAuth } from "../auth";
import { appPages } from "../navigation";

const drawerWidth = 248;

export default function AppLayout() {
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const auth = useAuth();
  const { user, isAdmin } = auth;
  const navItems = appPages
    .filter((page) => page.nav !== "hidden" && (page.nav === "all" || !isAdmin) && hasAccess(auth, page.access))
    .map((page) => [page.label(user.role), page.path] as const);
  const drawer = (
    <>
    <Box sx={{ px: 2, py: 1.5 }}>
      <Typography variant="body2" noWrap title={user.email}>{user.email}</Typography>
      <Typography variant="caption" color="text.secondary" component="div" noWrap>
        {roleLabels[user.role]}{user.mosqueName ? ` · ${user.mosqueName}` : ""}
      </Typography>
    </Box>
    <Divider />
    <List>
      {navItems.map(([label, href]) => (
        <ListItemButton
          key={href}
          component={NavLink}
          to={href}
          end={href === "/"}
          onClick={() => setMobileOpen(false)}
          sx={{ "&.active": { bgcolor: "action.selected" } }}
        >
          <ListItemText primary={label} />
        </ListItemButton>
      ))}
    </List>
    </>
  );

  return (
    <Box sx={{ display: "flex", minHeight: "100vh", width: "100%", overflowX: "hidden" }}>
      <AppBar
        position="fixed"
        sx={{
          zIndex: 1300,
          width: { sm: `calc(100% - ${drawerWidth}px)` },
          ml: { sm: `${drawerWidth}px` }
        }}
      >
        <Toolbar>
          <IconButton
            color="inherit"
            edge="start"
            onClick={() => setMobileOpen(true)}
            sx={{ display: { sm: "none" }, mr: 1 }}
            aria-label="Open navigation"
          >
            <MenuOutlinedIcon />
          </IconButton>
          <Typography
            variant="h6"
            noWrap
            sx={{ flexGrow: 1, minWidth: 0, fontSize: { xs: "1rem", sm: "1.25rem" }, lineHeight: 1.25 }}
          >
            {isAdmin
              ? <><Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>Muslim Community Lithuania </Box>Admin</>
              : user.mosqueName ?? "Mosque Admin"}
          </Typography>
          <Button
            color="inherit"
            size="small"
            sx={{ whiteSpace: "nowrap" }}
            onClick={() => {
              localStorage.removeItem("adminToken");
              navigate("/login");
            }}
          >
            Sign out
          </Button>
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { sm: drawerWidth }, flexShrink: { sm: 0 } }} aria-label="Admin navigation">
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            display: { xs: "block", sm: "none" },
            "& .MuiDrawer-paper": { width: drawerWidth, pt: 8 }
          }}
        >
          {drawer}
        </Drawer>
        <Drawer
          variant="permanent"
          sx={{
            display: { xs: "none", sm: "block" },
            "& .MuiDrawer-paper": { width: drawerWidth, pt: 8, boxSizing: "border-box" }
          }}
          open
        >
          {drawer}
        </Drawer>
      </Box>
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { xs: "100%", sm: `calc(100% - ${drawerWidth}px)` },
          minWidth: 0,
          p: { xs: 2, sm: 3 },
          pt: { xs: 10, sm: 11 },
          overflowX: "hidden"
        }}
      >
        <Outlet />
      </Box>
    </Box>
  );
}
